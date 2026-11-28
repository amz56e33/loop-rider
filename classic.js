// Port of ClassicView.java: Loop Rider version 1, "Classic".
(() => {
  'use strict';

  // ---------------------------------------------------------------- Path.set / Path.op (not in droid.js)

  /** Android's Path.Op, for the two operations the hoop uses. */
  const PathOp = { DIFFERENCE: 'DIFFERENCE', INTERSECT: 'INTERSECT' };

  function copyPath(src) {
    const p = new Path();
    p.addPath(src);
    p.setFillType(src.rule);
    return p;
  }

  /**
   * A path made with Android's Path.set() and Path.op(), which droid.js lacks: it keeps a copy of the
   * base path and of every path combined with it. drawOpPath() fills the base clipped to each
   * INTERSECT path and to the outside of each DIFFERENCE path, which covers the same area as the
   * Android result (only DIFFERENCE and INTERSECT are supported).
   */
  class OpPath {
    constructor() { this.base = new Path(); this.ops = []; }
    set(src) { this.base = copyPath(src); this.ops.length = 0; }
    op(other, mode) { this.ops.push([copyPath(other), mode]); return true; }
  }

  /** Canvas.drawPath() for an OpPath. */
  function drawOpPath(c, path, paint) {
    const w = c.getWidth(), h = c.getHeight();
    c.save();
    for (const [p, mode] of path.ops) {
      if (mode === PathOp.INTERSECT) {
        c.clipPath(p);
      } else {
        // The outside of p: a rectangle much bigger than the screen with p cut out of it.
        const out = new Path();
        out.setFillType(Path.FillType.EVEN_ODD);
        out.addRect(-w * 4, -h * 4, w * 5, h * 5, Path.Direction.CW);
        out.addPath(p);
        c.clipPath(out);
      }
    }
    c.drawPath(path.base, paint);
    c.restore();
  }

  // ---------------------------------------------------------------- the view

  const READY = 0, PLAYING = 1, DEAD = 2;

  const BACKGROUND = 0xFFE6EBE0;
  const HOOP = 0xFFED6A5A;
  const HOOP_WALL = 0xFFC9513F; // darker shade of HOOP for the inside wall
  const INK = 0xFF2B2D42;
  const INK_SOFT = 0xFF8D93AB;

  /**
   * Loop Rider version 1, "Classic": tap to make the hoop hop, keep the wire threaded through it.
   * Flat, light visual style.
   */
  class ClassicView {
    constructor(onExit) {
      this.running = false;
      this.pendingTap = false;
      this.tapX = 0;
      this.tapY = 0;

      this.W = 0;
      this.H = 0;
      this.U = 0; // size unit: the width of a phone held upright at this height (see unitOf)
      this.initialized = false;

      // Game state
      this.state = READY;
      this.time = 0;
      this.stateTime = 0;
      this.hoopX = 0; this.hoopY = 0; this.hoopVy = 0;
      this.rx = 0; this.ry = 0; this.thick = 0; // outer half-width, outer half-height, rim thickness
      this.gravity = 0; this.jumpV = 0;
      this.camX = 0; this.speed = 0; this.seg = 0;
      this.flatLeft = 0;
      this.score = 0; this.best = 0;
      this.newBest = false; this.bestChimed = false; this.exiting = false;
      this.shake = 0; this.flash = 0; this.scorePop = 0;

      /** Wire control points in world space: [x, y, scored(0/1)]. */
      this.wire = [];
      /** Shards: [x, y, vx, vy, life, angle, spin, size]. */
      this.shards = [];

      this.rnd = new JRandom();
      this.onExit = onExit;

      // Drawing
      this.fill = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.wirePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.thin = Typeface.create('sans-serif-light', Typeface.NORMAL);
      this.medium = Typeface.create('sans-serif-medium', Typeface.NORMAL);
      this.wirePath = new Path();
      this.outer = new Path(); this.inner = new Path(); this.hole = new Path();
      this.body = new OpPath(); this.wall = new OpPath();
      this.oval = new RectF();

      this.best = Worlds.best(Worlds.CLASSIC);
      this.sounds = new ClassicSounds(Prefs.getBoolean('muted', false));

      this.fill.setStyle(Paint.Style.FILL);
      this.wirePaint.setStyle(Paint.Style.STROKE);
      this.wirePaint.setStrokeJoin(Paint.Join.ROUND);
      this.wirePaint.setStrokeCap(Paint.Cap.ROUND);
      this.wirePaint.setColor(INK);
      this.textPaint.setTextAlign(Paint.Align.CENTER);
    }

    // ---------------------------------------------------------------- lifecycle

    resume() {
      this.running = true;
    }

    release() {
      this.sounds.release();
    }

    pause() {
      this.running = false;
    }

    /** What surfaceChanged did. */
    resize(width, height) {
      const sizeChanged = width !== this.W || height !== this.H;
      this.W = width;
      this.H = height;
      this.U = unitOf(width, height);
      if (!this.initialized || sizeChanged) this.reset();
      this.initialized = true;
    }

    /** What onTouchEvent did. */
    touch(type, x, y) {
      if (type === 'down') {
        this.tapX = x;
        this.tapY = y;
        this.pendingTap = true;
        return true;
      }
      return false;
    }

    /** One iteration of the Java run() loop. */
    frame(dt, c) {
      dt = Math.min(dt, 1 / 30);
      if (this.initialized) {
        this.update(dt);
        if (c) this.render(c);
      }
    }

    // ---------------------------------------------------------------- game logic

    reset() {
      const W = this.W, H = this.H, U = this.U;
      this.state = READY;
      this.stateTime = 0;
      this.score = 0;
      this.newBest = false;
      this.bestChimed = false;
      // Wide, chunky hoop seen at an angle.
      this.rx = U * 0.145;
      this.ry = U * 0.218;
      this.thick = U * 0.051;
      this.hoopX = Math.min(W * 0.32, U * 0.7); // on very wide screens, not pushed far right
      this.hoopY = H * 0.5;
      this.hoopVy = 0;
      this.gravity = H * 1.4;
      this.jumpV = -H * 0.28;
      this.camX = 0;
      this.speed = U * 0.42;
      this.seg = U * 0.2;
      this.flatLeft = 7;
      this.wire.length = 0;
      this.shards.length = 0;
      this.shake = 0;
      this.scorePop = 0;
      this.wirePaint.setStrokeWidth(U * 0.026);

      this.wire.push([-this.seg * 2, H * 0.5, 1]);
      this.wire.push([-this.seg, H * 0.5, 1]);
      this.extendWire();
    }

    extendWire() {
      const wire = this.wire, H = this.H;
      while (wire[wire.length - 1][0] < this.camX + this.W + this.seg * 3) {
        const lastP = wire[wire.length - 1];
        let y;
        if (this.flatLeft > 0) {
          this.flatLeft--;
          y = H * 0.5;
        } else {
          // Difficulty grows with score: bigger swings between points.
          const d = Math.min(this.score, 60) / 60;
          const amp = H * (0.045 + 0.07 * d);
          y = lastP[1] + (this.rnd.nextFloat() * 2 - 1) * amp;
          y = Math.max(H * 0.22, Math.min(H * 0.78, y));
        }
        const x = lastP[0] + this.seg;
        wire.push([x, y, x <= this.hoopX ? 1 : 0]);
      }
      // Drop points far off the left edge (keep one spare for the spline).
      while (wire.length > 4 && wire[2][0] < this.camX - this.seg) wire.splice(0, 1);
    }

    /** Wire height at a world x: a smooth Catmull-Rom curve through the control points. */
    wireY(wx) {
      const wire = this.wire, n = wire.length;
      for (let i = 0; i < n - 1; i++) {
        const p1 = wire[i], p2 = wire[i + 1];
        if (wx >= p1[0] && wx <= p2[0]) {
          const y0 = wire[Math.max(0, i - 1)][1];
          const y3 = wire[Math.min(n - 1, i + 2)][1];
          const y1 = p1[1], y2 = p2[1];
          const t = (wx - p1[0]) / (p2[0] - p1[0]);
          const t2 = t * t, t3 = t2 * t;
          return 0.5 * ((2 * y1) + (-y0 + y2) * t
            + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2
            + (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
        }
      }
      return wire[n - 1][1];
    }

    setState(s) {
      this.state = s;
      this.stateTime = 0;
    }

    update(dt) {
      const H = this.H, U = this.U;
      this.time += dt;
      this.stateTime += dt;
      let tap = this.pendingTap;
      this.pendingTap = false;
      if (tap && (this.state === READY || this.state === DEAD) && this.onMuteButton(this.tapX, this.tapY)) {
        this.sounds.setMuted(!this.sounds.isMuted());
        Prefs.putBoolean('muted', this.sounds.isMuted());
        if (!this.sounds.isMuted()) this.sounds.hop();
        tap = false;
      }
      if (tap && (this.state === READY || this.state === DEAD) && Ui.onWorldsButton(this.tapX, this.tapY, U)) {
        tap = false;
        if (!this.exiting) {
          this.exiting = true;
          post(this.onExit);
        }
      }

      switch (this.state) {
        case READY:
          this.hoopY = H * 0.5 + Math.sin(this.time * 2.6) * this.ry * 0.18;
          if (tap) {
            this.setState(PLAYING);
            this.hoopVy = this.jumpV;
            this.sounds.hop();
          }
          break;

        case PLAYING:
          if (tap) {
            this.hoopVy = this.jumpV;
            this.sounds.hop();
          }
          this.hoopVy += this.gravity * dt;
          this.hoopY += this.hoopVy * dt;
          this.speed = U * (0.42 + 0.012 * Math.min(this.score, 40));
          this.camX += this.speed * dt;
          this.extendWire();

          for (const p of this.wire) {
            if (p[2] === 0 && p[0] - this.camX <= this.hoopX) {
              p[2] = 1;
              this.score++;
              this.scorePop = 1;
              this.sounds.score(this.score);
            }
          }

          if (this.hitsWire() || this.hoopY - this.ry < 0 || this.hoopY + this.ry > H) this.die();
          break;

        case DEAD:
          if (this.newBest && !this.bestChimed && this.stateTime > 0.45) {
            this.bestChimed = true;
            this.sounds.best();
          }
          if (tap && this.stateTime > 0.7) this.reset();
          break;
      }

      for (let i = this.shards.length - 1; i >= 0; i--) {
        const s = this.shards[i];
        s[3] += this.gravity * 0.6 * dt;
        s[0] += s[2] * dt;
        s[1] += s[3] * dt;
        s[5] += s[6] * dt;
        s[4] -= dt;
        if (s[4] <= 0) this.shards.splice(i, 1);
      }
      this.shake = Math.max(0, this.shake - U * 0.1 * dt);
      this.flash = Math.max(0, this.flash - dt * 3);
      this.scorePop = Math.max(0, this.scorePop - dt * 5);
    }

    /** The wire must pass through the hoop's opening without touching the rim. */
    hitsWire() {
      const irx = this.rx - this.thick, iry = this.ry - this.thick;
      const margin = this.wirePaint.getStrokeWidth() * 0.5;
      const offsets = [-0.5, 0, 0.5];
      for (const o of offsets) {
        const half = iry * Math.sqrt(1 - o * o) - margin;
        const wy = this.wireY(this.camX + this.hoopX + o * irx);
        if (Math.abs(wy - this.hoopY) > half) return true;
      }
      return false;
    }

    die() {
      const U = this.U, rnd = this.rnd;
      this.setState(DEAD);
      this.shake = U * 0.035;
      this.flash = 1;
      this.sounds.crash();
      post(() => haptic());
      for (let i = 0; i < 26; i++) {
        const a = rnd.nextDouble() * Math.PI * 2;
        const v = U * (0.25 + rnd.nextFloat() * 0.55);
        const px = this.hoopX + Math.cos(a) * (this.rx - this.thick * 0.5);
        const py = this.hoopY + Math.sin(a) * (this.ry - this.thick * 0.5);
        this.shards.push([px, py, Math.cos(a) * v, Math.sin(a) * v - U * 0.35,
          0.9 + rnd.nextFloat() * 0.5, rnd.nextFloat() * 360, (rnd.nextFloat() * 2 - 1) * 540,
          this.thick * (0.5 + rnd.nextFloat() * 0.7)]);
      }
      if (this.score > this.best) {
        this.best = this.score;
        this.newBest = true;
        Worlds.saveBest(Worlds.CLASSIC, this.best);
      }
    }

    // ---------------------------------------------------------------- drawing

    render(c) {
      const W = this.W, H = this.H, fill = this.fill, oval = this.oval;
      c.drawColor(BACKGROUND);

      c.save();
      if (this.shake > 0) {
        c.translate((this.rnd.nextFloat() * 2 - 1) * this.shake, (this.rnd.nextFloat() * 2 - 1) * this.shake);
      }

      const showHoop = this.state !== DEAD;
      if (showHoop) this.buildHoop();

      // Back (left) half of the hoop goes behind the wire.
      if (showHoop) {
        c.save();
        c.clipRect(0, 0, this.hoopX, H);
        this.drawHoop(c);
        c.restore();
      }

      // Smooth wire, sampled from the spline used for collisions.
      const wirePath = this.wirePath;
      wirePath.reset();
      // Sampled at a phone's spacing, so the wire stays smooth on wide screens too.
      const step = this.U / 72;
      for (let sx = -step; sx <= W + step; sx += step) {
        const y = this.wireY(this.camX + sx);
        if (sx < 0) wirePath.moveTo(sx, y);
        else wirePath.lineTo(sx, y);
      }
      c.drawPath(wirePath, this.wirePaint);

      // Front (right) half over the wire.
      if (showHoop) {
        c.save();
        c.clipRect(this.hoopX, 0, W, H);
        this.drawHoop(c);
        c.restore();
      }

      // Shards from a crash
      fill.setColor(HOOP);
      for (const s of this.shards) {
        fill.setAlpha(Math.trunc(255 * Math.min(1, s[4] / 0.5)));
        c.save();
        c.rotate(s[5], s[0], s[1]);
        const hs = s[7] * 0.5;
        oval.set(s[0] - hs, s[1] - hs * 0.6, s[0] + hs, s[1] + hs * 0.6);
        // Same as drawRoundRect(oval, rx, ry, fill), passing the edges one by one.
        c.drawRoundRect(oval.left, oval.top, oval.right, oval.bottom, hs * 0.3, hs * 0.3, fill);
        c.restore();
      }
      fill.setAlpha(255);
      c.restore();

      if (this.flash > 0) {
        fill.setColor(Color.WHITE);
        fill.setAlpha(Math.trunc(200 * this.flash));
        c.drawRect(0, 0, W, H, fill);
        fill.setAlpha(255);
      }

      this.drawHud(c);
    }

    /**
     * Builds a thick hoop seen slightly from the side.
     * The light outer face runs over the top, right and bottom; the whole left side shows the
     * darker inside of the band. Shapes: O = outer ellipse, H = see-through opening (centred),
     * L = opening-sized ellipse shifted left by the rim thickness.
     *   light face = O - L - H
     *   dark face  = (L and O) - H
     */
    buildHoop() {
      const cx = this.hoopX, cy = this.hoopY, rx = this.rx, ry = this.ry, thick = this.thick;
      const irx = rx - thick, iry = ry - thick;
      const oval = this.oval;

      this.outer.reset();
      oval.set(cx - rx, cy - ry, cx + rx, cy + ry);
      this.outer.addOval(oval, Path.Direction.CW);

      this.inner.reset(); // H: the opening
      oval.set(cx - irx, cy - iry, cx + irx, cy + iry);
      this.inner.addOval(oval, Path.Direction.CW);

      this.hole.reset();  // L: opening shifted left so it reaches the outer edge
      oval.set(cx - irx - thick * 1.15, cy - iry * 1.04, cx + irx - thick, cy + iry * 1.04);
      this.hole.addOval(oval, Path.Direction.CW);

      this.body.set(this.outer);
      this.body.op(this.hole, PathOp.DIFFERENCE);
      this.body.op(this.inner, PathOp.DIFFERENCE);

      this.wall.set(this.hole);
      this.wall.op(this.outer, PathOp.INTERSECT);
      this.wall.op(this.inner, PathOp.DIFFERENCE);
    }

    drawHoop(c) {
      this.fill.setColor(HOOP);
      drawOpPath(c, this.body, this.fill);
      this.fill.setColor(HOOP_WALL);
      drawOpPath(c, this.wall, this.fill);
    }

    drawHud(c) {
      const W = this.W, H = this.H, U = this.U;
      const top = Safe.top; // the HUD text at the top stays below the notch / status bar
      const fadeIn = Math.min(1, this.stateTime / 0.35);
      const a = Math.trunc(255 * fadeIn);

      if (this.state === PLAYING) {
        const size = U * 0.2 * (1 + 0.18 * this.scorePop);
        this.text(c, String(this.score), W / 2, H * 0.17 + top, size, INK, 255, this.thin, 0);
      } else if (this.state === READY) {
        this.text(c, 'LOOP RIDER', W / 2, H * 0.17 + top, U * 0.105, INK, a, this.medium, 0.12);
        const pulse = 0.55 + 0.45 * Math.sin(this.time * 4);
        this.text(c, 'TAP TO HOP', W / 2, H * 0.235 + top, U * 0.05, INK_SOFT, Math.trunc(a * pulse), this.medium, 0.3);
        this.text(c, 'BEST', W / 2, H * 0.79, U * 0.04, INK_SOFT, a, this.medium, 0.3);
        this.text(c, String(this.best), W / 2, H * 0.865, U * 0.14, INK, a, this.thin, 0);
      } else {
        this.text(c, 'SCORE', W / 2, H * 0.14 + top, U * 0.04, INK_SOFT, a, this.medium, 0.3);
        this.text(c, String(this.score), W / 2, H * 0.255 + top, U * 0.26, INK, a, this.thin, 0);
        if (this.newBest) {
          this.text(c, 'NEW BEST!', W / 2, H * 0.315 + top, U * 0.05, HOOP, a, this.medium, 0.2);
        } else {
          this.text(c, 'BEST  ' + this.best, W / 2, H * 0.315 + top, U * 0.045, INK_SOFT, a, this.medium, 0.2);
        }
        if (this.stateTime > 0.7) {
          const pulse = 0.55 + 0.45 * Math.sin(this.time * 4);
          this.text(c, 'TAP TO RETRY', W / 2, H * 0.8, U * 0.05, INK, Math.trunc(255 * pulse), this.medium, 0.3);
        }
      }
      if (this.state !== PLAYING) {
        this.drawMuteButton(c, a);
        Ui.drawWorldsButton(c, this.fill, this.oval, U, INK_SOFT, a);
      }
    }

    // Mute button in the top-right corner of the menu screens (kept clear of the notch):
    // sized and inset by the unit U, anchored to the right edge.
    muteCx() { return this.W - this.U * 0.1 - Safe.right; }
    muteCy() { return this.U * 0.1 + Safe.top; }

    onMuteButton(x, y) {
      const r = this.U * 0.09;
      const dx = x - this.muteCx(), dy = y - this.muteCy();
      return dx * dx + dy * dy <= r * r;
    }

    /** A simple speaker icon: body + cone, with sound waves, or a cross when muted. */
    drawMuteButton(c, alpha) {
      const cx = this.muteCx(), cy = this.muteCy(), u = this.U * 0.012;
      const fill = this.fill, oval = this.oval;
      fill.setColor(INK_SOFT);
      fill.setAlpha(alpha);
      fill.setStyle(Paint.Style.FILL);
      const p = this.wirePath;
      p.reset();
      p.moveTo(cx - 3.2 * u, cy - 1.3 * u);
      p.lineTo(cx - 1.6 * u, cy - 1.3 * u);
      p.lineTo(cx + 0.6 * u, cy - 3.3 * u);
      p.lineTo(cx + 0.6 * u, cy + 3.3 * u);
      p.lineTo(cx - 1.6 * u, cy + 1.3 * u);
      p.lineTo(cx - 3.2 * u, cy + 1.3 * u);
      p.close();
      c.drawPath(p, fill);

      fill.setStyle(Paint.Style.STROKE);
      fill.setStrokeWidth(u * 0.55);
      fill.setStrokeCap(Paint.Cap.ROUND);
      if (this.sounds.isMuted()) {
        c.drawLine(cx + 1.9 * u, cy - 1.3 * u, cx + 4.5 * u, cy + 1.3 * u, fill);
        c.drawLine(cx + 1.9 * u, cy + 1.3 * u, cx + 4.5 * u, cy - 1.3 * u, fill);
      } else {
        oval.set(cx - 0.8 * u, cy - 2.2 * u, cx + 3.6 * u, cy + 2.2 * u);
        c.drawArc(oval, -45, 90, false, fill);
        oval.set(cx - 1.4 * u, cy - 3.6 * u, cx + 5.2 * u, cy + 3.6 * u);
        c.drawArc(oval, -45, 90, false, fill);
      }
      fill.setStyle(Paint.Style.FILL);
      fill.setAlpha(255);
    }

    text(c, s, x, y, size, color, alpha, tf, spacing) {
      const textPaint = this.textPaint;
      textPaint.setTypeface(tf);
      textPaint.setTextSize(size);
      textPaint.setLetterSpacing(spacing);
      textPaint.setColor(color);
      textPaint.setAlpha(alpha);
      c.drawText(s, x, y, textPaint);
    }
  }

  window.ClassicView = ClassicView;
})();
