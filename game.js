// Loop Rider versions 2 and 3 (a port of GameView.java): tap to make the ring hop, keep the rope
// threaded through it.
//
//  - Version 2, "Valley": mountains with day, night, snow and rain; a ring of light with a golden
//    halo on a braided rope; every tap plays the next note of a piano Prelude. Snow slowly settles
//    on the ring and the rope and some of it falls off the ring on every hop; in the rain the rope
//    gets wet and every hop shakes a few drops off the ring.
//  - Version 3, "Space": deep space with shooting stars; a crisp gold ring with a little glow on a
//    pale starlight rope; the space song plays while you tap, with a jump sound.
//
// The app shell drives it: resize(W, H), touch(type, x, y), frame(dt, c), resume/pause/release.
(() => {
  'use strict';

  const READY = 0, PLAYING = 1, DEAD = 2;

  const SHARD = 0xFFF6D58F;
  const INK = 0xFF2B2D42;

  /** Version 2's braided rope: tan rope, darker twist, light top edge; darker when wet. */
  const ROPE_V2 = 0xFF8C6B4B, ROPE_DARK = 0xFF5C442F, ROPE_LIGHT = 0xFFC9A47A;
  const ROPE_WET = 0xFF5A4230, ROPE_WET_DARK = 0xFF37271A;
  /** Version 3's clean, pale starlight rope. */
  const ROPE_V3 = 0xFFE6F2FF;

  /** Kinds of the bits shaken off the ring. */
  const POWDER = 0, CLUMP = 1, DROP = 2;

  const PULSE_TIME = 0.7;

  // ---------------------------------------------------------------- Path.set / Path.op (local)
  // droid.js has no path booleans, so a combined path is kept as a base shape plus the shapes it is
  // intersected with or cut by, and drawn with clips: the same pixels as Android's Path.op.

  const PathOp = { DIFFERENCE: 'difference', INTERSECT: 'intersect' };

  class OpPath {
    constructor() { this.base = null; this.ops = []; }
    set(src) { this.base = src; this.ops.length = 0; }
    op(path, mode) { this.ops.push([path, mode]); }
  }

  /** c.drawPath(op, paint) for an OpPath: base ∩ (INTERSECT shapes) − (DIFFERENCE shapes). */
  function drawOpPath(c, op, paint) {
    const w = c.getWidth(), h = c.getHeight();
    c.save();
    for (const [path, mode] of op.ops) {
      if (mode === PathOp.INTERSECT) {
        c.clipPath(path);
      } else {
        const out = new Path(); // everything except the path
        out.addRect(-w, -h, 2 * w, 2 * h, Path.Direction.CW);
        out.addPath(path);
        out.setFillType(Path.FillType.EVEN_ODD);
        c.clipPath(out);
      }
    }
    c.drawPath(op.base, paint);
    c.restore();
  }

  function lumps(v) {
    return 0.5 + 0.3 * Math.sin(v) + 0.2 * Math.sin(2.3 * v + 1.7);
  }

  class GameView {
    constructor(world, onExit) {
      this.world = world;
      this.space = world === Worlds.SPACE;
      this.onExit = onExit;
      this.exiting = false;

      this.running = false;
      this.pendingTap = false;
      this.tapX = 0;
      this.tapY = 0;
      this.surfaceReady = false;

      this.W = 0;
      this.H = 0;
      /** The size unit (see unitOf in shared.js): the screen width on a phone held upright. */
      this.U = 0;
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
      /** Route shape: gentle regular waves whose middle drifts slowly. */
      this.wavePhase = 0; this.waveCenter = 0;
      this.score = 0; this.best = 0;
      this.newBest = false; this.bestChimed = false;
      this.shake = 0; this.flash = 0; this.scorePop = 0;

      /** Wire control points in world space: [x, y, scored(0/1)]. */
      this.wire = [];
      /** Shards: [x, y, vx, vy, life, angle, spin, size]. */
      this.shards = [];
      /** Version 2: snow and water shaken off the ring: [x, y, vx, vy, life, max life, radius, kind]. */
      this.bits = [];
      /** When the ring last hopped, so the snow on it can dip and settle back. */
      this.shakeTime = -10;
      /** Soft gold pulses from the ring on the song's notes: [age, strength]. */
      this.pulses = [];
      this.seenNoteHits = 0;

      this.rnd = new JRandom();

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
      this.snowPath = new Path(); this.edgePath = new Path();
      this.edgePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.ropeXs = new Float32Array(80); this.ropeYs = new Float32Array(80);
      this.capX = new Float32Array(2 * 29); this.capY = new Float32Array(2 * 29);

      this.haloShader = null;
      this.glowShader = null;
      this.pulsePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.pulsePaint.setStyle(Paint.Style.STROKE);
      this.ringShader = null;
      this.ringShaderX = -1; this.ringShaderRx = -1;
      this.ringLinePaint = new Paint(Paint.ANTI_ALIAS_FLAG);

      this.best = Worlds.best(world);
      const muted = Prefs.getBoolean('muted', false);
      /*
       * The ring. Version 2: a ring of light, bright cream-gold with a faint dark outline so it
       * stays crisp on any sky. Version 3: richer gold with a deeper gold edge for deep space.
       */
      if (this.space) {
        this.scenery = new SpaceScenery();
        this.sounds = new SpaceSounds(muted);
        this.ringLeft = 0xFFF6C96A; this.ringMid = 0xFFFDF2DA; this.ringRight = 0xFFE9BF65;
        this.ringWall = 0xFFD9AE55; this.ringLine = 0xFFC9963F; this.newBestColor = 0xFFF6C96A;
      } else {
        this.scenery = new ValleyScenery();
        this.sounds = new PianoSounds(muted);
        this.ringLeft = 0xFFF6D58F; this.ringMid = 0xFFFFF8E6; this.ringRight = 0xFFFCE6B0;
        this.ringWall = 0xFFF0C77E; this.ringLine = 0x735B4A3A; this.newBestColor = 0xFFC48A45;
      }

      this.fill.setStyle(Paint.Style.FILL);
      this.wirePaint.setStyle(Paint.Style.STROKE);
      this.wirePaint.setStrokeJoin(Paint.Join.ROUND);
      this.wirePaint.setStrokeCap(Paint.Cap.ROUND);
      this.wirePaint.setColor(INK);
      this.textPaint.setTextAlign(Paint.Align.CENTER);
      this.edgePaint.setStyle(Paint.Style.STROKE);
      this.edgePaint.setStrokeCap(Paint.Cap.ROUND);
      this.edgePaint.setStrokeJoin(Paint.Join.ROUND);
    }

    // ---------------------------------------------------------------- lifecycle

    resume() {
      this.running = true;
      this.sounds.resume();
    }

    release() {
      this.sounds.release();
    }

    pause() {
      this.sounds.pause();
      this.running = false;
    }

    /** What surfaceChanged did. */
    resize(width, height) {
      const sizeChanged = width !== this.W || height !== this.H;
      this.W = width;
      this.H = height;
      this.U = unitOf(width, height);
      if (!this.initialized || sizeChanged) {
        this.scenery.resize(this.W, this.H, this.U);
        this.reset();
      }
      this.initialized = true;
      this.surfaceReady = true;
    }

    /** What onTouchEvent did: only a finger going down counts. */
    touch(type, x, y) {
      if (type === 'down') {
        this.tapX = x;
        this.tapY = y;
        this.pendingTap = true;
        return true;
      }
      return false;
    }

    /** One pass of the Java game loop. */
    frame(dt, c) {
      dt = Math.min(dt, 1 / 30);
      if (this.surfaceReady && this.initialized) {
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
      this.sounds.restartSong();
      this.wavePhase = 0;
      this.waveCenter = H * 0.5;
      // Wide, chunky hoop seen at an angle.
      this.rx = U * 0.145;
      this.ry = U * 0.218;
      this.thick = U * 0.051;
      // On a wide screen the ring stays near the left, where a phone would have it.
      this.hoopX = Math.min(W * 0.32, U * 0.7);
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
      this.bits.length = 0;
      this.shake = 0;
      this.scorePop = 0;
      this.wirePaint.setStrokeWidth(U * (this.space ? 0.014 : 0.026));

      this.wire.push([-this.seg * 2, H * 0.5, 1]);
      this.wire.push([-this.seg, H * 0.5, 1]);
      this.extendWire();
    }

    extendWire() {
      const W = this.W, H = this.H, wire = this.wire;
      while (wire[wire.length - 1][0] < this.camX + W + this.seg * 3) {
        const lastP = wire[wire.length - 1];
        let y;
        if (this.flatLeft > 0) {
          this.flatLeft--;
          y = H * 0.5;
        } else {
          // Difficulty: an easy, rhythmic start that grows slowly up to 80 points,
          // then gets properly hard from 80 to 150.
          const easy = Math.min(this.score, 80) / 80;
          const hard = Math.max(0, Math.min(this.score - 80, 70)) / 70;
          // Smooth regular waves, so steady tapping keeps the ring on the rope
          // and the notes come out in an even rhythm.
          const waveAmp = H * (0.022 + 0.035 * easy + 0.025 * hard);
          this.wavePhase += 0.8 + 0.45 * hard * this.rnd.nextFloat();
          // The middle of the waves wanders a little, more as the game goes on.
          this.waveCenter += (this.rnd.nextFloat() * 2 - 1) * H * (0.008 + 0.025 * easy + 0.03 * hard);
          this.waveCenter = Math.max(H * 0.38, Math.min(H * 0.62, this.waveCenter));
          const bump = (this.rnd.nextFloat() * 2 - 1) * H * (0.003 + 0.02 * easy + 0.05 * hard);
          y = this.waveCenter + Math.sin(this.wavePhase) * waveAmp + bump;
          y = Math.max(H * 0.24, Math.min(H * 0.76, y));
        }
        const x = lastP[0] + this.seg;
        wire.push([x, y, x <= this.hoopX ? 1 : 0]);
      }
      // Drop points far off the left edge (keep one spare for the spline).
      while (wire.length > 4 && wire[2][0] < this.camX - this.seg) wire.splice(0, 1);
    }

    /** Wire height at a world x: a smooth Catmull-Rom curve through the control points. */
    wireY(wx) {
      const wire = this.wire;
      const n = wire.length;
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
      const U = this.U, H = this.H;
      this.time += dt;
      this.stateTime += dt;
      this.scenery.update(dt, this.state === PLAYING ? this.speed : 0);
      let tap = this.pendingTap;
      this.pendingTap = false;
      if (tap && (this.state === READY || this.state === DEAD) && this.onMuteButton(this.tapX, this.tapY)) {
        this.sounds.setMuted(!this.sounds.isMuted());
        Prefs.putBoolean('muted', this.sounds.isMuted());
        if (!this.sounds.isMuted()) this.sounds.best();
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
            this.sounds.tap();
            if (!this.space) this.shakeOff();
          }
          break;

        case PLAYING:
          if (tap) {
            this.hoopVy = this.jumpV;
            this.sounds.tap();
            if (!this.space) this.shakeOff();
          }
          this.hoopVy += this.gravity * dt;
          this.hoopY += this.hoopVy * dt;
          this.speed = U * (0.40 + 0.0025 * Math.min(this.score, 80)
            + 0.005 * Math.max(0, Math.min(this.score - 80, 70)));
          this.camX += this.speed * dt;
          this.extendWire();

          for (const p of this.wire) {
            if (p[2] === 0 && p[0] - this.camX <= this.hoopX) {
              p[2] = 1;
              this.score++;
              this.scorePop = 1;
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

      const shards = this.shards;
      for (let i = shards.length - 1; i >= 0; i--) {
        const s = shards[i];
        s[3] += this.gravity * 0.6 * dt;
        s[0] += s[2] * dt;
        s[1] += s[3] * dt;
        s[5] += s[6] * dt;
        s[4] -= dt;
        if (s[4] <= 0) shards.splice(i, 1);
      }
      const bits = this.bits;
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b[4] -= dt;
        if (b[4] <= 0) {
          bits.splice(i, 1);
          continue;
        }
        const kind = Math.trunc(b[7]);
        if (kind === POWDER) {
          // Light powder: slows in the air and drifts down, spreading a little.
          b[2] *= Math.exp(-dt * 2);
          b[3] = Math.min(b[3] + H * 0.3 * dt, U * 0.12);
          b[6] += this.thick * 0.12 * dt;
        } else {
          b[3] += H * (kind === CLUMP ? 1.3 : 1.1) * dt;
        }
        // The ring moves on through the air, so what falls off is left behind a little.
        const behind = this.state === PLAYING ? this.speed * (kind === POWDER ? 0.35 : 0.15) : 0;
        b[0] += (b[2] - behind) * dt;
        b[1] += b[3] * dt;
      }
      const hits = this.sounds.noteHits();
      if (hits !== this.seenNoteHits) {
        if (this.state === PLAYING && this.pulses.length < 4) this.pulses.push([0, 1]);
        this.seenNoteHits = hits;
      }
      const pulses = this.pulses;
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p[0] += dt;
        if (p[0] > PULSE_TIME || this.state === DEAD) pulses.splice(i, 1);
      }
      this.shake = Math.max(0, this.shake - U * 0.1 * dt);
      this.flash = Math.max(0, this.flash - dt * 3);
      this.scorePop = Math.max(0, this.scorePop - dt * 5);
    }

    /**
     * Version 2: a hop shakes some of the settled snow off the top of the ring (a puff of
     * powder and a clump or two), or, when it's wet, a few drops of water. Not too much.
     */
    shakeOff() {
      const U = this.U, rnd = this.rnd;
      const hoopX = this.hoopX, hoopY = this.hoopY, rx = this.rx, ry = this.ry, thick = this.thick;
      this.shakeTime = this.time;
      if (this.bits.length > 80) return;
      const depth = this.scenery.snowDepth(), wet = this.scenery.wetness();
      const powder = Math.round(9 * depth), clumps = Math.round(2 * depth);
      for (let i = 0; i < powder; i++) {
        const th = (rnd.nextFloat() - 0.5) * 1.7 - Math.PI / 2;
        this.bits.push([hoopX + rx * Math.cos(th), hoopY + ry * Math.sin(th) - thick * 0.25,
          (rnd.nextFloat() - 0.5) * U * 0.3, -U * (0.04 + rnd.nextFloat() * 0.14),
          1.1, 1.1, thick * (0.1 + rnd.nextFloat() * 0.13), POWDER]);
      }
      for (let i = 0; i < clumps; i++) {
        const th = (rnd.nextFloat() - 0.5) * 1.4 - Math.PI / 2;
        this.bits.push([hoopX + rx * 1.05 * Math.cos(th), hoopY + ry * Math.sin(th),
          (rnd.nextFloat() - 0.5) * U * 0.2, -U * (0.04 + rnd.nextFloat() * 0.08),
          1, 1, thick * (0.13 + rnd.nextFloat() * 0.1), CLUMP]);
      }
      const spray = Math.round(12 * wet), drips = Math.round(4 * wet);
      for (let i = 0; i < spray; i++) {
        const th = rnd.nextFloat() * Math.PI * 2;
        const cs = Math.cos(th), sn = Math.sin(th);
        this.bits.push([hoopX + rx * cs, hoopY + ry * sn,
          cs * U * (0.2 + rnd.nextFloat() * 0.3), sn * U * 0.25 - U * 0.2,
          0.7, 0.7, U * (0.006 + rnd.nextFloat() * 0.005), DROP]);
      }
      for (let i = 0; i < drips; i++) {
        const th = Math.PI / 2 + (rnd.nextFloat() - 0.5) * 2;
        this.bits.push([hoopX + rx * Math.cos(th), hoopY + ry * Math.sin(th),
          (rnd.nextFloat() - 0.5) * U * 0.04, U * rnd.nextFloat() * 0.08,
          0.8, 0.8, U * (0.007 + rnd.nextFloat() * 0.005), DROP]);
      }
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
        Worlds.saveBest(this.world, this.best);
      }
    }

    // ---------------------------------------------------------------- drawing

    render(c) {
      const W = this.W, H = this.H, fill = this.fill, oval = this.oval;
      this.scenery.drawBackground(c);

      c.save();
      if (this.shake > 0) {
        c.translate((this.rnd.nextFloat() * 2 - 1) * this.shake, (this.rnd.nextFloat() * 2 - 1) * this.shake);
      }

      const showHoop = this.state !== DEAD;
      if (showHoop) this.buildHoop();

      if (showHoop) {
        if (this.space) {
          // A little glow, only a little, and a soft pulse on each note of the song.
          this.drawGlow(c);
          this.drawPulses(c);
        } else {
          // The ring of light's halo: soft in daylight, bright at night.
          this.drawHalo(c);
        }
      }

      // Web: Android's clipRect is not anti-aliased (it snaps to whole pixels); the canvas clip is,
      // which would leave a faint seam down the ring where the two halves meet. Snap like Android.
      const split = Math.round(this.hoopX);

      // Back (left) half of the hoop goes behind the rope.
      if (showHoop) {
        c.save();
        c.clipRect(0, 0, split, H);
        this.drawHoop(c);
        c.restore();
      }

      this.drawRope(c);

      // Front (right) half over the rope.
      if (showHoop) {
        c.save();
        c.clipRect(split, 0, W, H);
        this.drawHoop(c);
        c.restore();
      }

      if (!this.space) {
        if (showHoop) {
          this.drawRingSnow(c);
          this.drawRingShine(c);
        }
        this.drawBits(c);
      }

      // Shards from a crash
      fill.setColor(SHARD);
      for (const s of this.shards) {
        fill.setAlpha(Math.trunc(255 * Math.min(1, s[4] / 0.5)));
        c.save();
        c.rotate(s[5], s[0], s[1]);
        const hs = s[7] * 0.5;
        oval.set(s[0] - hs, s[1] - hs * 0.6, s[0] + hs, s[1] + hs * 0.6);
        c.drawRoundRect(oval, hs * 0.3, hs * 0.3, fill);
        c.restore();
      }
      fill.setAlpha(255);
      c.restore();

      this.scenery.drawWeather(c);

      if (this.flash > 0) {
        fill.setColor(Color.WHITE);
        fill.setAlpha(Math.trunc(200 * this.flash));
        c.drawRect(0, 0, W, H, fill);
        fill.setAlpha(255);
      }

      this.drawHud(c);
    }

    /** The rope, following the same curve the collisions use. */
    drawRope(c) {
      if (!this.space) {
        this.drawBraidedRope(c);
        return;
      }
      // Version 3: a clean, pale starlight rope.
      const W = this.W;
      this.wirePath.reset();
      // Sampled at a phone's spacing, so the rope stays smooth on wide screens too.
      const step = this.U / 72;
      for (let sx = -step; sx <= W + step; sx += step) {
        const y = this.wireY(this.camX + sx);
        if (sx < 0) this.wirePath.moveTo(sx, y);
        else this.wirePath.lineTo(sx, y);
      }
      this.wirePaint.setColor(ROPE_V3);
      c.drawPath(this.wirePath, this.wirePaint);
    }

    /** Version 2: a braided rope that gathers snow, and gets wet and drips in the rain. */
    drawBraidedRope(c) {
      const W = this.W, H = this.H, camX = this.camX;
      const wirePaint = this.wirePaint, wirePath = this.wirePath, fill = this.fill;
      // Sampled at a phone's spacing, so the rope and its snow stay smooth on wide screens too.
      const step = this.U / 72;
      const need = Math.ceil(W / step) + 4;
      if (this.ropeXs.length < need) { this.ropeXs = new Float32Array(need); this.ropeYs = new Float32Array(need); }
      const ropeXs = this.ropeXs, ropeYs = this.ropeYs;
      const w = wirePaint.getStrokeWidth();
      const rain = this.scenery.rain(), depth = this.scenery.snowDepth(), wet = this.scenery.wetness();

      wirePath.reset();
      let count = 0;
      for (let sx = -step; sx <= W + step && count < ropeXs.length; sx += step) {
        const y = this.wireY(camX + sx);
        ropeXs[count] = sx;
        ropeYs[count++] = y;
        if (sx < 0) wirePath.moveTo(sx, y);
        else wirePath.lineTo(sx, y);
      }
      wirePaint.setStrokeWidth(w);
      wirePaint.setColor(Scenery.mix(ROPE_V2, ROPE_WET, wet));
      c.drawPath(wirePath, wirePaint);

      // Twisted strands: short diagonal strokes fixed to the rope, so they travel with it.
      wirePaint.setColor(Scenery.mix(ROPE_DARK, ROPE_WET_DARK, wet));
      wirePaint.setStrokeWidth(w * 0.2);
      const gap = w * 0.85;
      const first = Math.floor((camX - gap) / gap) * gap;
      for (let wx = first; wx < camX + W + gap; wx += gap) {
        const sx = wx - camX;
        const y = this.wireY(wx);
        const dy = (this.wireY(wx + 1) - this.wireY(wx - 1)) * 0.5;
        const len = Math.sqrt(1 + dy * dy);
        const tx = 1 / len, ty = dy / len;    // along the rope
        const nx = -ty, ny = tx;              // across the rope
        const h = w * 0.42, d = w * 0.3;
        c.drawLine(sx - nx * h - tx * d, y - ny * h - ty * d, sx + nx * h + tx * d, y + ny * h + ty * d, wirePaint);
      }

      // Light along the top edge of the dry rope.
      if (wet < 0.99) {
        wirePaint.setColor(ROPE_LIGHT);
        wirePaint.setAlpha(Math.trunc(140 * (1 - wet)));
        wirePaint.setStrokeWidth(w * 0.2);
        c.save();
        c.translate(0, -w * 0.28);
        c.drawPath(wirePath, wirePaint);
        c.restore();
      }
      // Wet: a bright shine along the top and little glints on the strands.
      if (wet > 0.01) {
        wirePaint.setColor(Color.WHITE);
        wirePaint.setAlpha(Math.trunc(158 * wet));
        wirePaint.setStrokeWidth(w * 0.12);
        c.save();
        c.translate(0, -w * 0.3);
        c.drawPath(wirePath, wirePaint);
        c.restore();
        fill.setColor(Color.WHITE);
        fill.setAlpha(Math.trunc(204 * wet));
        const g = w * 0.85;
        for (let k = Math.floor(camX / g); k * g < camX + W + g; k++) {
          const h = Math.sin(k * 12.9898) * 43758.5453;
          if (h - Math.floor(h) < 0.6) continue;
          const wx = k * g;
          c.drawCircle(wx - camX, this.wireY(wx), w * 0.07, fill);
        }
        fill.setAlpha(255);
      }
      wirePaint.setAlpha(255);
      wirePaint.setStrokeWidth(w);

      // Snow settled along the top of the whole rope, lumpy, growing as it keeps snowing.
      if (depth > 0.01) this.drawRopeSnow(c, w, depth, count);

      // Rain drops hanging under the rope, swelling and falling one by one.
      if (rain > 0.02) {
        const dropGap = this.seg * 0.37;
        const startX = Math.floor(camX / dropGap) * dropGap;
        fill.setColor(0xFFE4EEF5);
        for (let wx = startX; wx < camX + W + dropGap; wx += dropGap) {
          const phase = (this.time * 0.6 + Math.abs(Math.sin(wx * 12.9898)) * 7) % 1;
          const sx = wx - camX;
          const y = this.wireY(wx) + w * 0.5;
          const r = w * 0.16 * (0.5 + phase);
          const fall = phase > 0.85 ? (phase - 0.85) / 0.15 * H * 0.05 : 0;
          fill.setAlpha(Math.trunc(200 * rain * (phase > 0.85 ? 1 - (phase - 0.85) / 0.15 : 1)));
          c.drawCircle(sx, y + r + fall, r, fill);
        }
        fill.setAlpha(255);
      }
    }

    snowColor() { return Scenery.mix(0xFFF8FBFD, 0xFFC9D3E8, this.scenery.night()); }

    snowShadow() { return Scenery.mix(0xFF9BB2CC, 0xFF4E5E88, this.scenery.night()); }

    /** Version 2: a band of snow on top of the rope, everywhere along it. */
    drawRopeSnow(c, w, depth, count) {
      const snowPath = this.snowPath, edgePath = this.edgePath;
      const ropeXs = this.ropeXs, ropeYs = this.ropeYs;
      snowPath.reset();
      edgePath.reset();
      const rise = Math.min(1, depth * 3);
      for (let i = 0; i < count; i++) {
        const sx = ropeXs[i], y = ropeYs[i];
        const t = w * (0.32 + 0.22 * lumps((this.camX + sx) / (w * 1.7))) * depth;
        const top = y - w * 0.3 - (w * 0.12 + t) * rise;
        if (i === 0) snowPath.moveTo(sx, top);
        else snowPath.lineTo(sx, top);
        if (i === 0) edgePath.moveTo(sx, y - w * 0.26);
        else edgePath.lineTo(sx, y - w * 0.26);
      }
      for (let i = count - 1; i >= 0; i--) snowPath.lineTo(ropeXs[i], ropeYs[i] - w * 0.3);
      snowPath.close();
      this.fill.setColor(this.snowColor());
      c.drawPath(snowPath, this.fill);
      this.edgePaint.setColor(this.snowShadow());
      this.edgePaint.setAlpha(140);
      this.edgePaint.setStrokeWidth(w * 0.13);
      c.drawPath(edgePath, this.edgePaint);
    }

    /**
     * Version 2: snow settled on the ring: a soft cap over the top and a little in the bottom
     * of the opening. It grows while it snows and dips for a moment when a hop shakes some off.
     */
    drawRingSnow(c) {
      const depth = this.scenery.snowDepth();
      if (depth < 0.02) return;
      const hoopX = this.hoopX, hoopY = this.hoopY, rx = this.rx, ry = this.ry, thick = this.thick;
      const capX = this.capX, capY = this.capY, edgePath = this.edgePath, edgePaint = this.edgePaint;
      const snow = this.snowColor(), shadow = this.snowShadow();
      const dip = 1 - 0.3 * Math.exp(-(this.time - this.shakeTime) * 1.2);

      // The cap: from the ring's outer edge outwards, thickest at the top.
      const n = 28;
      const cap = thick * 0.8 * depth * dip;
      for (let j = 0; j <= n; j++) {
        const ph = -1 + 2 * j / n;
        const th = ph - Math.PI / 2;
        const cs = Math.cos(th), sn = Math.sin(th);
        let nx = cs / rx, ny = sn / ry;
        const l = Math.hypot(nx, ny);
        nx /= l;
        ny /= l;
        const px = hoopX + rx * cs, py = hoopY + ry * sn;
        const e = Math.max(0, 1 - ph * ph);
        const h = cap * Math.pow(e, 0.6) * (1 + 0.12 * (Math.sin(ph * 9 + 1.3) * 0.6
          + Math.sin(ph * 17 + 0.4) * 0.4));
        capX[j] = px - nx * thick * 0.14;
        capY[j] = py - ny * thick * 0.14;
        capX[n + 1 + j] = px + nx * h;
        capY[n + 1 + j] = py + ny * h;
      }
      this.drawBand(c, n, snow, shadow, thick * 0.12, 153);
      // A bright edge along the sunny side of the cap.
      edgePath.reset();
      for (let j = 3; j <= n * 0.55; j++) {
        if (j === 3) edgePath.moveTo(capX[n + 1 + j], capY[n + 1 + j]);
        else edgePath.lineTo(capX[n + 1 + j], capY[n + 1 + j]);
      }
      edgePaint.setColor(Color.WHITE);
      edgePaint.setAlpha(242);
      edgePaint.setStrokeWidth(Math.max(1.5, this.U * 0.003));
      c.drawPath(edgePath, edgePaint);

      // A little snow lying in the bottom of the opening.
      const irx = rx - thick, iry = ry - thick, inner = thick * 0.35 * depth;
      for (let j = 0; j <= n; j++) {
        const ph = (-1 + 2 * j / n) * 0.75;
        const th = Math.PI / 2 + ph;
        const cs = Math.cos(th), sn = Math.sin(th);
        let nx = cs / irx, ny = sn / iry;
        const l = Math.hypot(nx, ny);
        nx /= l;
        ny /= l;
        const px = hoopX + irx * cs, py = hoopY + iry * sn;
        const e = Math.max(0, 1 - (ph / 0.75) * (ph / 0.75));
        const h = inner * Math.pow(e, 0.6);
        capX[j] = px + nx * thick * 0.08;
        capY[j] = py + ny * thick * 0.08;
        capX[n + 1 + j] = px - nx * h;
        capY[n + 1 + j] = py - ny * h;
      }
      this.drawBand(c, n, snow, shadow, thick * 0.08, 115);
    }

    /** Fills the band between capX/Y[0..n] (its base) and [n+1..2n+1] (its top), shading the base. */
    drawBand(c, n, color, shadow, edgeWidth, edgeAlpha) {
      const snowPath = this.snowPath, edgePath = this.edgePath, capX = this.capX, capY = this.capY;
      snowPath.reset();
      edgePath.reset();
      for (let j = 0; j <= n; j++) {
        if (j === 0) {
          snowPath.moveTo(capX[j], capY[j]);
          edgePath.moveTo(capX[j], capY[j]);
        } else {
          snowPath.lineTo(capX[j], capY[j]);
          edgePath.lineTo(capX[j], capY[j]);
        }
      }
      for (let j = n; j >= 0; j--) snowPath.lineTo(capX[n + 1 + j], capY[n + 1 + j]);
      snowPath.close();
      this.fill.setColor(color);
      c.drawPath(snowPath, this.fill);
      this.edgePaint.setColor(shadow);
      this.edgePaint.setAlpha(edgeAlpha);
      this.edgePaint.setStrokeWidth(edgeWidth);
      c.drawPath(edgePath, this.edgePaint);
    }

    /** Version 2: a wet ring shines. */
    drawRingShine(c) {
      const wet = this.scenery.wetness();
      if (wet < 0.02) return;
      const hoopX = this.hoopX, hoopY = this.hoopY, rx = this.rx, ry = this.ry, thick = this.thick;
      this.edgePaint.setColor(Color.WHITE);
      this.edgePaint.setAlpha(Math.trunc(191 * wet));
      this.edgePaint.setStrokeWidth(thick * 0.16);
      this.oval.set(hoopX - rx + thick * 0.35, hoopY - ry + thick * 0.35, hoopX + rx - thick * 0.35, hoopY + ry - thick * 0.35);
      c.drawArc(this.oval, -72, 40, false, this.edgePaint);
      c.drawArc(this.oval, 20, 14, false, this.edgePaint);
    }

    /** Version 2: the snow and water a hop shook off the ring. */
    drawBits(c) {
      if (this.bits.length === 0) return;
      const fill = this.fill, edgePaint = this.edgePaint;
      const snow = this.snowColor(), shadow = this.snowShadow();
      for (const b of this.bits) {
        const a = b[4] / b[5], r = b[6];
        const kind = Math.trunc(b[7]);
        if (kind === POWDER) {
          fill.setColor(snow);
          fill.setAlpha(Math.trunc(217 * a));
          c.drawCircle(b[0], b[1], r, fill);
        } else if (kind === CLUMP) {
          fill.setColor(shadow);
          fill.setAlpha(Math.trunc(150 * Math.min(1, a * 3)));
          c.drawCircle(b[0], b[1] + r * 0.2, r, fill);
          fill.setColor(snow);
          fill.setAlpha(Math.trunc(255 * Math.min(1, a * 3)));
          c.drawCircle(b[0], b[1], r * 0.95, fill);
        } else {
          fill.setColor(0xFFE8F3FC);
          fill.setAlpha(Math.trunc(242 * a));
          c.drawCircle(b[0], b[1], r, fill);
          edgePaint.setColor(0xFF3C5578);
          edgePaint.setAlpha(Math.trunc(115 * a));
          edgePaint.setStrokeWidth(Math.max(1, this.U * 0.0015));
          c.drawCircle(b[0], b[1], r, edgePaint);
          fill.setColor(Color.WHITE);
          fill.setAlpha(Math.trunc(255 * a));
          c.drawCircle(b[0] - r * 0.35, b[1] - r * 0.35, r * 0.35, fill);
        }
      }
      fill.setAlpha(255);
    }

    /** Version 2: the ring of light's golden halo, brighter at night. */
    drawHalo(c) {
      if (this.haloShader === null) {
        this.haloShader = new RadialGradient(0, 0, 1,
          [0xFFFFD68C, 0x59FFD68C, 0x00FFD68C], [0, 0.55, 1],
          Shader.TileMode.CLAMP);
      }
      const pulse = 1 + 0.05 * Math.sin(this.time * 2.2);
      c.save();
      c.translate(this.hoopX, this.hoopY);
      c.scale(this.rx * 2.2 * pulse, this.ry * 1.9 * pulse);
      this.fill.setShader(this.haloShader);
      this.fill.setAlpha(Math.trunc(255 * (0.45 + 0.3 * Math.min(1, this.scenery.night()))));
      c.drawCircle(0, 0, 1, this.fill);
      this.fill.setShader(null);
      this.fill.setAlpha(255);
      c.restore();
    }

    /** A faint warm halo behind the ring. */
    drawGlow(c) {
      if (this.glowShader === null) {
        this.glowShader = new RadialGradient(0, 0, 1,
          [0x29FFD68C, 0x0FFFD68C, 0x00FFD68C], [0, 0.55, 1],
          Shader.TileMode.CLAMP);
      }
      const pulse = 1 + 0.04 * Math.sin(this.time * 2.2);
      c.save();
      c.translate(this.hoopX, this.hoopY);
      c.scale(this.rx * 1.9 * pulse, this.ry * 1.6 * pulse);
      this.fill.setShader(this.glowShader);
      this.fill.setAlpha(255);
      c.drawCircle(0, 0, 1, this.fill);
      this.fill.setShader(null);
      c.restore();
    }

    /** Thin gold rings growing out of the hoop as the song plays its notes. */
    drawPulses(c) {
      if (this.pulses.length === 0) return;
      const p = this.pulsePaint;
      const hoopX = this.hoopX, hoopY = this.hoopY, rx = this.rx, ry = this.ry;
      p.setStrokeWidth(Math.max(2, this.U * 0.005));
      for (const u of this.pulses) {
        const k = u[0] / PULSE_TIME;
        p.setColor(this.ringLeft);
        p.setAlpha(Math.trunc(255 * 0.4 * (1 - k) * u[1]));
        this.oval.set(hoopX - rx * (1.02 + 0.45 * k), hoopY - ry * (1.02 + 0.3 * k),
          hoopX + rx * (1.02 + 0.45 * k), hoopY + ry * (1.02 + 0.3 * k));
        c.drawOval(this.oval, p);
      }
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
      // Light falls across the ring: warmer gold on the left, almost white in the middle.
      if (this.ringShader === null || this.ringShaderX !== this.hoopX || this.ringShaderRx !== this.rx) {
        this.ringShaderX = this.hoopX;
        this.ringShaderRx = this.rx;
        this.ringShader = new LinearGradient(this.hoopX - this.rx, 0, this.hoopX + this.rx, 0,
          [this.ringLeft, this.ringMid, this.ringRight], [0, 0.6, 1],
          Shader.TileMode.CLAMP);
      }
      const fill = this.fill;
      fill.setShader(this.ringShader);
      drawOpPath(c, this.body, fill);
      fill.setShader(null);
      fill.setColor(this.ringWall);
      drawOpPath(c, this.wall, fill);

      const ringLinePaint = this.ringLinePaint;
      ringLinePaint.setStyle(Paint.Style.STROKE);
      ringLinePaint.setColor(this.ringLine);
      ringLinePaint.setStrokeWidth(Math.max(1.5, this.U * 0.0045));
      c.drawPath(this.outer, ringLinePaint);
      c.drawPath(this.inner, ringLinePaint);
    }

    drawHud(c) {
      const W = this.W, H = this.H, U = this.U;
      // Web: the whole HUD moves down below the iPhone's notch / status bar (0 elsewhere).
      const top = Safe.top;
      const fadeIn = Math.min(1, this.stateTime / 0.35);
      const a = Math.trunc(255 * fadeIn);
      const ink = this.scenery.ink(), inkSoft = this.scenery.inkSoft();

      if (this.state === PLAYING) {
        const size = U * 0.2 * (1 + 0.18 * this.scorePop);
        this.text(c, String(this.score), W / 2, H * 0.17 + top, size, ink, 255, this.thin, 0);
      } else if (this.state === READY) {
        this.text(c, 'LOOP RIDER', W / 2, H * 0.17 + top, U * 0.105, ink, a, this.medium, 0.12);
        const pulse = 0.55 + 0.45 * Math.sin(this.time * 4);
        this.text(c, 'TAP TO HOP', W / 2, H * 0.235 + top, U * 0.05, inkSoft, Math.trunc(a * pulse), this.medium, 0.3);
        this.text(c, 'BEST  ' + this.best, W / 2, H * 0.3 + top, U * 0.05, ink, a, this.medium, 0.2);
      } else {
        this.text(c, 'SCORE', W / 2, H * 0.14 + top, U * 0.04, inkSoft, a, this.medium, 0.3);
        this.text(c, String(this.score), W / 2, H * 0.255 + top, U * 0.26, ink, a, this.thin, 0);
        if (this.newBest) {
          this.text(c, 'NEW BEST!', W / 2, H * 0.315 + top, U * 0.05, this.newBestColor, a, this.medium, 0.2);
        } else {
          this.text(c, 'BEST  ' + this.best, W / 2, H * 0.315 + top, U * 0.045, inkSoft, a, this.medium, 0.2);
        }
        if (this.stateTime > 0.7) {
          const pulse = 0.55 + 0.45 * Math.sin(this.time * 4);
          this.text(c, 'TAP TO RETRY', W / 2, H * 0.4 + top, U * 0.05, ink, Math.trunc(255 * pulse), this.medium, 0.3);
        }
      }
      if (this.state !== PLAYING) {
        this.drawMuteButton(c, a);
        Ui.drawWorldsButton(c, this.fill, this.oval, U, inkSoft, a);
      }
    }

    // Mute button in the top-right corner of the menu screens (kept clear of the notch on the web).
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
      fill.setColor(this.scenery.inkSoft());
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

  window.GameView = GameView;
})();
