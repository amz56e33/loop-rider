// Port of MenuView.java: the first screens of the app.
//
//  1. A magical "Made By Mirz" intro: hundreds of sparks spiral in out of a violet night sky and
//     gather into the lettering, a ring of light blooms, a golden swash draws itself under the
//     name, a sweep of light crosses it and little stars twinkle around it. Tap to skip.
//  2. The world picker: three live cards, one per version of the game. The last world played
//     is marked. Tap a card to play it.
(() => {
  'use strict';

  const INTRO = 0, PICK = 1;

  // Intro timeline, in seconds.
  const GATHER_START = 0.25;  // the sparks start spiralling in
  const TEXT_IN = 1.95;       // the crisp lettering appears
  const SWASH_IN = 2.35;      // the underline starts drawing itself
  const SHIMMER_AT = 2.75;    // a sweep of light crosses the name
  const FADE_OUT = 4.45;      // the intro fades away...
  const INTRO_END = 5.0;      // ...and the picker comes in

  const PARTICLES = 620;

  const BG_TOP = 0xFF1A0C38, BG_BOTTOM = 0xFF05030D;
  const GOLD = 0xFFF6C96A, GOLD_LIGHT = 0xFFFFEDB8, GOLD_DEEP = 0xFFC98A2E;
  const LAVENDER = 0xFFD9CCFF;

  // The three worlds, as cards.
  const LABEL = ['VERSION 1', 'VERSION 2', 'VERSION 3'];
  const NAME = ['Classic', 'Valley', 'Space'];
  const SUBTITLE = [
    'The original · light and simple',
    'Mountains, snow and rain · piano',
    'Deep space · music while you tap'];
  const CLASSIC_BG = 0xFFE6EBE0, CLASSIC_INK = 0xFF2B2D42, CLASSIC_INK_SOFT = 0xFF6F7591;
  const RING = [
    [0xFFED6A5A, 0xFFED6A5A, 0xFFED6A5A, 0xFFC9513F],   // classic coral hoop: face ×3, wall
    [0xFFF6D58F, 0xFFFFF8E6, 0xFFFCE6B0, 0xFFF0C77E],   // valley ring of light
    [0xFFF6C96A, 0xFFFDF2DA, 0xFFE9BF65, 0xFFD9AE55]];  // space gold ring
  const ROPE = [CLASSIC_INK, 0xFF8C6B4B, 0xFFE6F2FF];

  // Background: a violet night with drifting nebulae and twinkling stars.
  const NEBULA = [   // x, y (× W, H), radius x (× W), radius y (× U), phase
    [0.18, 0.22, 0.85, 0.7, 0],
    [0.85, 0.55, 0.75, 0.9, 2],
    [0.35, 0.88, 0.9, 0.6, 4]];
  const NEBULA_COLORS = [
    [0x55934BFF, 0x22934BFF, 0x00934BFF],
    [0x40FF4FB0, 0x18FF4FB0, 0x00FF4FB0],
    [0x404C7BFF, 0x184C7BFF, 0x004C7BFF]];

  // Around the name, never on a letter: dx in half the name's width (±1 is its edge), dy in name
  // size, both from the name's centre; then size and delay.
  const SPARKLES = [
    [-1.12, -0.5, 0.12, 0.0], [0.95, -0.72, 0.09, 0.35], [1.2, 0.02, 0.12, 0.7],
    [-1.2, 0.18, 0.07, 1.0], [0.27, -1.02, 0.065, 0.55], [-0.25, -0.98, 0.055, 1.25],
    [0.55, 0.88, 0.065, 0.9]];

  class MenuView {
    /**
     * @param intro     true to play the "Made By Mirz" intro first (on launch)
     * @param lastWorld the last world played (1..3), marked on its card
     * @param muted     the player's mute setting, for the intro's sound
     * @param onPick    called with the world the player chose
     */
    constructor(intro, lastWorld, muted, onPick) {
      this.laidOut = false;
      this.W = 0; this.H = 0;
      this.U = 0;   // the size unit (see unitOf): text, strokes and sparkles scale with it

      this.magic = null;
      this.magicPlayed = false;

      this.state = 0;
      this.time = 0; this.introTime = 0; this.pickTime = 0; this.scroll = 0;

      // Touches, handed from touch() to the next frame.
      this.downPending = false; this.upPending = false;
      this.downX = 0; this.downY = 0; this.upX = 0; this.upY = 0;
      this.pressed = -1; this.chosen = -1;
      this.chosenTime = 0;
      this.delivered = false;
      this.press = new Float32Array(3);

      this.rnd = new JRandom(2026);
      this.paint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.byPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.namePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.shinePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
      // An elegant italic serif: every letter of "Mirz" reads clearly, even the small "rz".
      this.script = Typeface.create('serif', Typeface.BOLD_ITALIC);
      this.light = Typeface.create('sans-serif-light', Typeface.NORMAL);
      this.medium = Typeface.create('sans-serif-medium', Typeface.NORMAL);
      this.bold = Typeface.create('sans-serif', Typeface.BOLD);

      // Background: a violet night with drifting nebulae and twinkling stars.
      this.skyShader = null;
      this.nebula = new Array(3);
      this.stars = new Array(150);   // x, y (0..1), size, phase, speed
      this.star4 = new Path();

      // Intro lettering.
      this.nameSize = 0; this.nameBaseline = 0; this.byBaseline = 0; this.nameWidth = 0;
      this.textCx = 0; this.textCy = 0;
      this.goldShader = null; this.shimmerShader = null; this.burstShader = null;
      this.shimmerMatrix = new Matrix();
      this.swash = new Path(); this.swashPart = new Path();
      this.swashMeasure = null;
      this.swashPos = new Float32Array(2);

      // Sparks: where they gather to, where they start, when, how fast and how much they swirl.
      this.ptx = new Float32Array(PARTICLES); this.pty = new Float32Array(PARTICLES);
      this.psx = new Float32Array(PARTICLES); this.psy = new Float32Array(PARTICLES);
      this.pDelay = new Float32Array(PARTICLES); this.pDur = new Float32Array(PARTICLES);
      this.pSpin = new Float32Array(PARTICLES); this.pSize = new Float32Array(PARTICLES);
      this.pColor = new Int32Array(PARTICLES);

      // Picker.
      this.cards = [new RectF(), new RectF(), new RectF()];
      this.cardPath = [new Path(), new Path(), new Path()];
      this.cardW = 0; this.cardH = 0; this.cardRadius = 0;
      this.valley = new ValleyScenery();
      this.space = new SpaceScenery();
      this.ringShader = new Array(3);
      this.glowShader = new Array(3);
      this.captionShade = null;
      this.rope = new Path();
      this.oval = new RectF();

      this.lastWorld = lastWorld;
      this.onPick = onPick;
      this.state = intro ? INTRO : PICK;
      if (intro && !muted) {
        try {
          this.magic = new MagicSound();
          if (this.magic != null) this.magic.setVolume(0.9);
        } catch (e) {
          this.magic = null;
        }
      }

      const rnd = this.rnd;
      for (let i = 0; i < this.stars.length; i++) {
        this.stars[i] = [rnd.nextFloat(), rnd.nextFloat(), 0.4 + rnd.nextFloat() * rnd.nextFloat() * 1.6,
          rnd.nextFloat() * 6.28, 0.6 + rnd.nextFloat() * 1.8];
      }
      // A four-pointed twinkle star, one unit tall.
      const star4 = this.star4;
      star4.moveTo(0, -1);
      star4.quadTo(0.13, -0.13, 1, 0);
      star4.quadTo(0.13, 0.13, 0, 1);
      star4.quadTo(-0.13, 0.13, -1, 0);
      star4.quadTo(-0.13, -0.13, 0, -1);
      star4.close();

      for (let i = 0; i < 3; i++) {
        this.nebula[i] = new RadialGradient(0, 0, 1, NEBULA_COLORS[i], [0, 0.45, 1], Shader.TileMode.CLAMP);
      }
      this.burstShader = new RadialGradient(0, 0, 1, [0x00FFE2A0, 0x99FFE2A0, 0x00FFE2A0],
        [0.55, 0.85, 1], Shader.TileMode.CLAMP);
      this.glowShader[0] = null;
      this.glowShader[1] = new RadialGradient(0, 0, 1, [0xFFFFD68C, 0x59FFD68C, 0x00FFD68C],
        [0, 0.55, 1], Shader.TileMode.CLAMP);
      this.glowShader[2] = new RadialGradient(0, 0, 1, [0x29FFD68C, 0x0FFFD68C, 0x00FFD68C],
        [0, 0.55, 1], Shader.TileMode.CLAMP);

      this.stroke.setStyle(Paint.Style.STROKE);
      this.stroke.setStrokeCap(Paint.Cap.ROUND);
      this.stroke.setStrokeJoin(Paint.Join.ROUND);

      this.byPaint.setTypeface(this.light);
      this.byPaint.setTextAlign(Paint.Align.CENTER);
      this.byPaint.setColor(LAVENDER);
      this.byPaint.setLetterSpacing(0.45);
      this.namePaint.setTypeface(this.script);
      this.namePaint.setTextAlign(Paint.Align.CENTER);
      this.namePaint.setLetterSpacing(0.03);
      this.shinePaint.setTypeface(this.script);
      this.shinePaint.setLetterSpacing(0.03);
      this.shinePaint.setTextAlign(Paint.Align.CENTER);
    }

    // ---------------------------------------------------------------- lifecycle

    /** The app shell runs frame() while the menu is resumed (the Java started its loop thread here). */
    resume() { }

    pause() {
      try {
        if (this.magic != null && this.magic.isPlaying()) this.magic.pause();
      } catch (e) { /* ignored */ }
    }

    release() {
      if (this.magic != null) {
        this.magic.release();
        this.magic = null;
      }
    }

    /** surfaceChanged: lays the screen out again when its size changes. */
    resize(width, height) {
      if (!this.laidOut || width !== this.W || height !== this.H) {
        this.W = Math.max(1, width);
        this.H = Math.max(1, height);
        this.U = unitOf(this.W, this.H);
        this.layout();
        this.laidOut = true;
      }
    }

    touch(type, x, y) {
      switch (type) {
        case 'down':
          this.downX = x;
          this.downY = y;
          this.downPending = true;
          break;
        case 'up':
          this.upX = x;
          this.upY = y;
          this.upPending = true;
          break;
        case 'cancel':
          this.upX = -1;
          this.upY = -1;
          this.upPending = true;
          break;
      }
    }

    /** One pass of the Java run() loop. */
    frame(dt, c) {
      dt = Math.min(dt, 1 / 30);
      if (this.laidOut) {
        this.update(dt);
        this.render(c);
      }
    }

    // ---------------------------------------------------------------- layout

    layout() {
      const W = this.W, H = this.H, U = this.U;
      this.skyShader = new LinearGradient(0, 0, 0, H, BG_TOP, BG_BOTTOM, Shader.TileMode.CLAMP);

      // The intro lettering: "MADE BY" small and spaced out, "Mirz" big, golden and glowing.
      this.nameSize = U * 0.34;
      this.namePaint.setTextSize(this.nameSize);
      let w = this.namePaint.measureText('Mirz');
      if (w > U * 0.66) {
        this.nameSize *= U * 0.66 / w;
        this.namePaint.setTextSize(this.nameSize);
        w = this.namePaint.measureText('Mirz');
      }
      this.nameWidth = w;
      this.shinePaint.setTextSize(this.nameSize);
      this.byPaint.setTextSize(U * 0.042);
      this.nameBaseline = H * 0.47 + this.nameSize * 0.3;
      this.byBaseline = this.nameBaseline - this.nameSize * 0.9;
      this.textCx = W / 2;
      this.textCy = this.nameBaseline - this.nameSize * 0.35;
      this.goldShader = new LinearGradient(0, this.nameBaseline - this.nameSize * 0.75, 0, this.nameBaseline + this.nameSize * 0.15,
        [GOLD_LIGHT, GOLD, GOLD_DEEP], [0, 0.55, 1], Shader.TileMode.CLAMP);
      this.namePaint.setShader(this.goldShader);
      const band = this.nameSize * 0.55;
      this.shimmerShader = new LinearGradient(0, 0, band, band * 0.4,
        [0x00FFFFFF, 0xD9FFFFFF, 0x00FFFFFF], null, Shader.TileMode.CLAMP);
      this.shinePaint.setShader(this.shimmerShader);

      // The swash: a sweeping underline that finishes in a little curl.
      const s = this.nameSize, x0 = W / 2 - w * 0.56, x1 = W / 2 + w * 0.52, y = this.nameBaseline + s * 0.27;
      const swash = this.swash;
      swash.reset();
      swash.moveTo(x0, y + s * 0.02);
      swash.cubicTo(x0 + w * 0.32, y + s * 0.13, x0 + w * 0.72, y - s * 0.07, x1, y - s * 0.05);
      swash.cubicTo(x1 + s * 0.14, y - s * 0.04, x1 + s * 0.11, y - s * 0.24, x1 - s * 0.02, y - s * 0.17);
      this.swashMeasure = new PathMeasure(swash, false);

      this.sampleText();

      // The picker's cards.
      const top = H * 0.135, bottom = H * 0.915, gap = H * 0.022;
      this.cardH = (bottom - top - 2 * gap) / 3;
      this.cardW = Math.min(W * 0.86, this.cardH * 2.2);
      this.cardRadius = U * 0.045;
      const left = (W - this.cardW) / 2;
      for (let i = 0; i < 3; i++) {
        const t = top + i * (this.cardH + gap);
        this.cards[i].set(left, t, left + this.cardW, t + this.cardH);
        this.cardPath[i].reset();
        this.cardPath[i].addRoundRect(this.cards[i], this.cardRadius, this.cardRadius, Path.Direction.CW);
      }
      this.valley.resize(Math.trunc(this.cardW), Math.trunc(this.cardH));
      this.space.resize(Math.trunc(this.cardW), Math.trunc(this.cardH));
      const ringX = this.cardW * 0.74, rx = this.ringRx();
      for (let i = 0; i < 3; i++) {
        this.ringShader[i] = new LinearGradient(ringX - rx, 0, ringX + rx, 0,
          [RING[i][0], RING[i][1], RING[i][2]], [0, 0.6, 1], Shader.TileMode.CLAMP);
      }
      this.captionShade = new LinearGradient(0, this.cardH, this.cardW * 0.7, this.cardH * 0.25,
        0xA6000000, 0x00000000, Shader.TileMode.CLAMP);
    }

    /** Picks where each spark lands: random points inside the lettering. */
    sampleText() {
      const W = this.W, H = this.H, U = this.U, rnd = this.rnd;
      const k = 0.25;
      const bw = Math.max(1, Math.trunc(W * k)), bh = Math.max(1, Math.trunc(H * k));
      // An offscreen canvas stands in for the ALPHA_8 bitmap.
      const { el, c: bc } = Canvas.offscreen(bw, bh);
      bc.scale(k, k);
      const by = new Paint(this.byPaint);
      by.setColor(Color.BLACK);
      const name = new Paint(this.namePaint);
      name.setShader(null);
      name.clearShadowLayer();
      name.setColor(Color.BLACK);
      bc.drawText('MADE BY', W / 2, this.byBaseline, by);
      bc.drawText('Mirz', W / 2, this.nameBaseline, name);

      const a = el.getContext('2d').getImageData(0, 0, bw, bh).data;
      el.width = 0; el.height = 0;   // bm.recycle()
      const hits = new Int32Array(bw * bh);
      let n = 0;
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          if (a[4 * (y * bw + x) + 3] > 140) hits[n++] = y * bw + x;
        }
      }

      const R = Math.max(W, H);
      const byLine = this.byBaseline + (this.nameBaseline - this.byBaseline) * 0.3;
      for (let i = 0; i < PARTICLES; i++) {
        let tx, ty;
        if (n > 0) {
          const p = hits[rnd.nextInt(n)];
          tx = (p % bw + rnd.nextFloat()) / k;
          ty = (Math.trunc(p / bw) + rnd.nextFloat()) / k;
        } else {
          tx = this.textCx + (rnd.nextFloat() - 0.5) * this.nameWidth;
          ty = this.textCy + (rnd.nextFloat() - 0.5) * this.nameSize * 0.6;
        }
        this.ptx[i] = tx;
        this.pty[i] = ty;
        const ang = rnd.nextDouble() * Math.PI * 2;
        const r = R * (0.45 + 0.4 * rnd.nextFloat());
        this.psx[i] = this.textCx + Math.cos(ang) * r;
        this.psy[i] = this.textCy + Math.sin(ang) * r;
        // They land left to right: tx across a phone-wide band centred on the screen (0..1).
        this.pDelay[i] = GATHER_START + rnd.nextFloat() * 0.5 + ((tx - (W - U) / 2) / U) * 0.35;
        this.pDur[i] = 1.05 + rnd.nextFloat() * 0.35;
        this.pSpin[i] = 2.2 + rnd.nextFloat() * 1.6;
        this.pSize[i] = 0.6 + rnd.nextFloat() * 0.8;
        const c = rnd.nextFloat();
        if (ty < byLine) this.pColor[i] = c < 0.6 ? LAVENDER : 0xFFFFFFFF;
        else this.pColor[i] = c < 0.45 ? GOLD : c < 0.8 ? GOLD_LIGHT : 0xFFFFFFFF;
      }
    }

    // ---------------------------------------------------------------- update

    update(dt) {
      this.time += dt;
      const down = this.downPending;
      this.downPending = false;
      const up = this.upPending;
      this.upPending = false;

      if (this.state === INTRO) {
        this.introTime += dt;
        if (!this.magicPlayed) {
          this.magicPlayed = true;
          try {
            if (this.magic != null) this.magic.start();
          } catch (e) { /* ignored */ }
        }
        if (down && this.introTime < FADE_OUT) this.introTime = FADE_OUT;   // tap to skip
        if (this.introTime >= INTRO_END) {
          this.state = PICK;
          this.pickTime = 0;
        }
      } else {
        this.pickTime += dt;
        if (this.chosen < 0) {
          if (down && this.pickTime > 0.35) this.pressed = this.cardAt(this.downX, this.downY);
          if (up) {
            if (this.pressed >= 0 && this.cardAt(this.upX, this.upY) === this.pressed) {
              this.chosen = this.pressed;
              this.chosenTime = 0;
            }
            this.pressed = -1;
          }
        } else {
          this.chosenTime += dt;
          if (this.chosenTime > 0.2 && !this.delivered) {
            this.delivered = true;
            const world = this.chosen + 1;
            post(() => this.onPick(world));
          }
        }
      }

      for (let i = 0; i < 3; i++) {
        const target = (this.pressed === i || (this.chosen === i && this.chosenTime < 0.1)) ? 1 : 0;
        this.press[i] += (target - this.press[i]) * Math.min(1, dt * 16);
      }
      const speed = this.cardW * 0.32;
      this.scroll += speed * dt;
      this.valley.update(dt, speed);
      this.space.update(dt, speed);
    }

    cardAt(x, y) {
      for (let i = 0; i < 3; i++) if (this.cards[i].contains(x, y)) return i;
      return -1;
    }

    // ---------------------------------------------------------------- drawing

    render(c) {
      this.drawSky(c);
      if (this.state === INTRO) this.drawIntro(c);
      else this.drawPicker(c);
    }

    drawSky(c) {
      const W = this.W, H = this.H, U = this.U, paint = this.paint, time = this.time;
      paint.setShader(this.skyShader);
      c.drawRect(0, 0, W, H, paint);
      for (let i = 0; i < 3; i++) {
        const n = NEBULA[i];
        const x = W * (n[0] + 0.05 * Math.sin(time * 0.11 + n[4]));
        const y = H * (n[1] + 0.03 * Math.cos(time * 0.09 + n[4]));
        c.save();
        c.translate(x, y);
        // As wide as the screen, as tall as on a phone of this height.
        c.scale(W * n[2], U * n[3]);
        paint.setShader(this.nebula[i]);
        c.drawCircle(0, 0, 1, paint);
        c.restore();
      }
      paint.setShader(null);

      paint.setColor(0xFFFFFFFF);
      const base = U * 0.0028;
      for (const s of this.stars) {
        const tw = 0.5 + 0.5 * Math.sin(time * s[4] + s[3]);
        const x = s[0] * W, y = s[1] * H;
        paint.setAlpha(Math.trunc(40 + 190 * tw * Math.min(1, s[2])));
        c.drawCircle(x, y, base * s[2], paint);
        if (s[2] > 1.4 && tw > 0.75) {
          this.drawSparkle(c, x, y, base * s[2] * 4.5 * (tw - 0.75) * 4, Math.trunc(200 * (tw - 0.75) * 4),
            0xFFFFFFFF, 0);
        }
      }
      paint.setAlpha(255);
    }

    /** A four-pointed twinkle with a soft dot of light in the middle. */
    drawSparkle(c, x, y, size, alpha, color, angle) {
      if (size <= 0 || alpha <= 0) return;
      const paint = this.paint;
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.scale(size, size);
      paint.setColor(color);
      paint.setAlpha(alpha);
      c.drawPath(this.star4, paint);
      paint.setAlpha(Math.trunc(alpha / 4));
      c.drawCircle(0, 0, 0.35, paint);
      c.restore();
      paint.setAlpha(255);
    }

    // ---------------------------------------------------------------- the intro

    drawIntro(c) {
      const U = this.U, paint = this.paint;
      const t = this.introTime;
      const out = 1 - Scenery.smooth((t - FADE_OUT) / (INTRO_END - FADE_OUT));

      this.drawSparks(c, t, out);

      // A ring of light blooms out from the name when the sparks land.
      const b = (t - TEXT_IN + 0.05) / 1.0;
      if (b > 0 && b < 1) {
        const r = U * (0.2 + 0.7 * easeOut(b));
        c.save();
        c.translate(this.textCx, this.textCy);
        c.scale(r, r * 0.8);
        paint.setShader(this.burstShader);
        paint.setAlpha(Math.trunc(255 * (1 - b) * (1 - b) * out));
        c.drawCircle(0, 0, 1, paint);
        paint.setShader(null);
        paint.setAlpha(255);
        c.restore();
      }

      const txt = Scenery.smooth((t - TEXT_IN) / 0.6) * out;
      if (txt > 0) this.drawLettering(c, t, txt);

      const sw = (t - SWASH_IN) / 0.85;
      if (sw > 0) this.drawSwash(c, Scenery.smooth(sw), out * Math.min(1, sw * 4));

      // Little stars twinkling around the name.
      for (const s of SPARKLES) {
        const local = t - (TEXT_IN + 0.15 + s[3]);
        if (local <= 0) continue;
        const phase = local % 1.5;
        if (phase >= 1) continue;
        const env = Math.sin(Math.PI * phase);
        this.drawSparkle(c, this.textCx + s[0] * this.nameWidth * 0.5, this.textCy + s[1] * this.nameSize,
          s[2] * this.nameSize * env, Math.trunc(255 * env * out), phase < 0.5 ? 0xFFFFFFFF : GOLD_LIGHT, local * 40);
      }

      // Fade in from black at the very start.
      const black = 1 - Scenery.smooth(t / 0.7);
      if (black > 0) c.drawColor(Color.argb(Math.trunc(255 * black), 0, 0, 0));
    }

    drawSparks(c, t, out) {
      const fade = 1 - Scenery.smooth((t - TEXT_IN - 0.25) / 0.75);
      if (fade <= 0) return;
      const paint = this.paint, stroke = this.stroke;
      const base = this.U * 0.0042;
      stroke.setStrokeWidth(base * 0.9);
      for (let i = 0; i < PARTICLES; i++) {
        let p = (t - this.pDelay[i]) / this.pDur[i];
        if (p <= 0) continue;
        p = Math.min(1, p);
        const e = easeOut(p);
        const hx = this.sparkX(i, e), hy = this.sparkY(i, e);
        let a = Math.min(1, p * 5) * fade * out;
        if (p >= 1) a *= 0.75 + 0.25 * Math.sin(t * 9 + i);   // landed: shimmer a little
        const alpha = Math.trunc(255 * a);
        if (alpha <= 0) continue;
        if (p < 1) {
          // A short streak behind the spark shows the spiral.
          const e0 = easeOut(Math.max(0, p - 0.06));
          stroke.setColor(this.pColor[i]);
          stroke.setAlpha(Math.trunc(alpha / 2));
          c.drawLine(this.sparkX(i, e0), this.sparkY(i, e0), hx, hy, stroke);
        }
        const r = base * this.pSize[i] * (1 + (1 - e) * 0.9);
        paint.setColor(this.pColor[i]);
        paint.setAlpha(Math.trunc(alpha / 5));
        c.drawCircle(hx, hy, r * 2.6, paint);
        paint.setAlpha(alpha);
        c.drawCircle(hx, hy, r, paint);
      }
      paint.setAlpha(255);
    }

    /** A spark's position: its start offset, shrinking and turning as it spirals onto its target. */
    sparkX(i, e) {
      const ang = this.pSpin[i] * (1 - e), k = 1 - e;
      const dx = this.psx[i] - this.ptx[i], dy = this.psy[i] - this.pty[i];
      return this.ptx[i] + (dx * Math.cos(ang) - dy * Math.sin(ang)) * k;
    }

    sparkY(i, e) {
      const ang = this.pSpin[i] * (1 - e), k = 1 - e;
      const dx = this.psx[i] - this.ptx[i], dy = this.psy[i] - this.pty[i];
      return this.pty[i] + (dx * Math.sin(ang) + dy * Math.cos(ang)) * k;
    }

    drawLettering(c, t, a) {
      const W = this.W;
      this.byPaint.setAlpha(Math.trunc(235 * a));
      c.drawText('MADE BY', W / 2, this.byBaseline, this.byPaint);

      this.namePaint.setShadowLayer(this.nameSize * 0.055, 0, 0, Color.argb(Math.trunc(190 * a), 255, 196, 96));
      this.namePaint.setAlpha(Math.trunc(255 * a));
      c.drawText('Mirz', W / 2, this.nameBaseline, this.namePaint);

      const s = (t - SHIMMER_AT) / 0.9;
      if (s > 0 && s < 1) {
        const band = this.nameSize * 0.55;
        const start = W / 2 - this.nameWidth / 2 - band * 1.2;
        this.shimmerMatrix.setTranslate(start + (this.nameWidth + band * 1.4) * easeInOut(s), 0);
        this.shimmerShader.setLocalMatrix(this.shimmerMatrix);
        this.shinePaint.setAlpha(Math.trunc(255 * a));
        c.drawText('Mirz', W / 2, this.nameBaseline, this.shinePaint);
      }
    }

    drawSwash(c, p, a) {
      if (a <= 0) return;
      const stroke = this.stroke;
      const len = this.swashMeasure.getLength();
      this.swashPart.reset();
      this.swashMeasure.getSegment(0, len * p, this.swashPart, true);
      stroke.setColor(GOLD);
      stroke.setAlpha(Math.trunc(255 * a));
      stroke.setStrokeWidth(this.nameSize * 0.034);
      stroke.setShadowLayer(this.nameSize * 0.05, 0, 0, Color.argb(Math.trunc(170 * a), 255, 196, 96));
      c.drawPath(this.swashPart, stroke);
      stroke.clearShadowLayer();
      stroke.setAlpha(255);
      if (p < 1) {
        this.swashMeasure.getPosTan(len * p, this.swashPos, null);
        this.drawSparkle(c, this.swashPos[0], this.swashPos[1], this.nameSize * 0.09, Math.trunc(255 * a),
          0xFFFFFFFF, this.time * 200);
      }
    }

    // ---------------------------------------------------------------- the picker

    drawPicker(c) {
      const W = this.W, H = this.H, U = this.U, textPaint = this.textPaint, namePaint = this.namePaint;
      const inn = Scenery.smooth(this.pickTime / 0.5);

      textPaint.setTextAlign(Paint.Align.CENTER);
      textPaint.setTypeface(this.medium);
      textPaint.setLetterSpacing(0.28);
      textPaint.setTextSize(U * 0.042);
      textPaint.setColor(0xFFE9E1FF);
      textPaint.setAlpha(Math.trunc(235 * inn));
      // Web only: below the iPhone's status bar / notch. Moved down by Safe.top, scaled to keep the
      // title the same share of the way from the status bar to the first card (a full Safe.top
      // would put it on the first card); with no status bar it sits at H * 0.088 as on Android.
      c.drawText('CHOOSE YOUR WORLD', W / 2 + U * 0.006, H * 0.088 + Safe.top * (1 - 0.088 / 0.135), textPaint);

      for (let i = 0; i < 3; i++) this.drawCard(c, i);

      // A small signature at the bottom.
      textPaint.setTextAlign(Paint.Align.LEFT);
      textPaint.setTypeface(this.light);
      textPaint.setLetterSpacing(0.3);
      textPaint.setTextSize(U * 0.028);
      const byW = textPaint.measureText('MADE BY ');
      namePaint.setTextSize(U * 0.062);
      namePaint.setTextAlign(Paint.Align.LEFT);
      namePaint.setShader(null);
      const mirzW = namePaint.measureText('Mirz');
      const x = (W - byW - mirzW) / 2, y = H * 0.962;
      textPaint.setColor(LAVENDER);
      textPaint.setAlpha(Math.trunc(170 * inn));
      c.drawText('MADE BY ', x, y, textPaint);
      namePaint.setColor(GOLD);
      namePaint.setShadowLayer(U * 0.012, 0, 0, Color.argb(Math.trunc(150 * inn), 255, 196, 96));
      namePaint.setAlpha(Math.trunc(255 * inn));
      c.drawText('Mirz', x + byW, y + U * 0.004, namePaint);
      namePaint.setTextSize(this.nameSize);
      namePaint.setTextAlign(Paint.Align.CENTER);
      namePaint.setShader(this.goldShader);
    }

    drawCard(c, i) {
      const U = this.U, H = this.H, stroke = this.stroke, cardRadius = this.cardRadius;
      const e = easeOut(Math.max(0, Math.min(1, (this.pickTime - 0.1 - i * 0.1) / 0.55)));
      if (e <= 0) return;
      const r = this.cards[i];
      const last = i + 1 === this.lastWorld;
      const scale = 1 - 0.035 * this.press[i];

      c.save();
      c.translate(0, (1 - e) * H * 0.05);
      c.scale(scale, scale, r.centerX(), r.centerY());
      const alpha = Math.trunc(255 * e);
      const pad = U * 0.03;
      if (alpha < 255) c.saveLayerAlpha(r.left - pad, r.top - pad, r.right + pad, r.bottom + pad, alpha);

      // The last world played glows softly.
      if (last) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.4);
        stroke.setColor(GOLD);
        stroke.setAlpha(Math.trunc(40 + 40 * pulse));
        stroke.setStrokeWidth(U * 0.022);
        c.drawRoundRect(r, cardRadius, cardRadius, stroke);
      }

      c.save();
      c.clipPath(this.cardPath[i]);
      c.translate(r.left, r.top);
      this.drawPreview(c, i);
      this.drawCaption(c, i, last);
      if (this.chosen === i) {
        const f = Math.max(0, 1 - this.chosenTime / 0.25);
        if (f > 0) c.drawColor(Color.argb(Math.trunc(90 * f), 255, 255, 255));
      }
      c.restore();

      stroke.setColor(last ? GOLD : 0x30FFFFFF);
      stroke.setStrokeWidth(last ? U * 0.0065 : U * 0.0025);
      c.drawRoundRect(r, cardRadius, cardRadius, stroke);

      if (alpha < 255) c.restore();
      c.restore();
    }

    ringRx() { return this.cardH * 0.23 * 0.665; }

    /** A little live scene of the world: its sky, its rope and its ring riding along. */
    drawPreview(c, i) {
      const paint = this.paint, stroke = this.stroke, oval = this.oval;
      if (i === 0) c.drawColor(CLASSIC_BG);
      else if (i === 1) this.valley.drawBackground(c);
      else this.space.drawBackground(c);

      const ry = this.cardH * 0.23, rx = this.ringRx(), thick = this.cardH * 0.06;
      const ringX = this.cardW * 0.74, ringY = this.ropeY(i, ringX);

      if (this.glowShader[i] != null) {
        const pulse = 1 + 0.05 * Math.sin(this.time * 2.2);
        c.save();
        c.translate(ringX, ringY);
        if (i === 1) c.scale(rx * 2.2 * pulse, ry * 1.9 * pulse);
        else c.scale(rx * 1.9, ry * 1.6);
        paint.setShader(this.glowShader[i]);
        paint.setAlpha(i === 1 ? 150 : 255);
        c.drawCircle(0, 0, 1, paint);
        paint.setShader(null);
        paint.setAlpha(255);
        c.restore();
      }

      oval.set(ringX - rx + thick / 2, ringY - ry + thick / 2, ringX + rx - thick / 2, ringY + ry - thick / 2);
      stroke.setStrokeWidth(thick);
      // Back of the ring: the inside wall, then the face.
      c.save();
      c.translate(thick * 0.3, 0);
      stroke.setColor(RING[i][3]);
      c.drawOval(oval, stroke);
      c.restore();
      stroke.setShader(this.ringShader[i]);
      c.drawOval(oval, stroke);
      stroke.setShader(null);

      this.drawRope(c, i);

      // Front of the ring, over the rope: the rope runs through it.
      stroke.setStrokeWidth(thick);
      stroke.setStrokeCap(Paint.Cap.BUTT);
      stroke.setShader(this.ringShader[i]);
      c.drawArc(oval, 90, 180, false, stroke);
      stroke.setShader(null);
      stroke.setStrokeCap(Paint.Cap.ROUND);
      if (i === 1) {
        stroke.setColor(0x735B4A3A);
        stroke.setStrokeWidth(Math.max(1.5, this.U * 0.003));
        oval.inset(-thick / 2, -thick / 2);
        c.drawArc(oval, 90, 180, false, stroke);
      }

      if (i === 1) this.valley.drawWeather(c);
    }

    ropeY(i, x) {
      const cardH = this.cardH;
      const k = (x + this.scroll * (1 + i * 0.07)) / this.cardW;
      return cardH * 0.4 + cardH * 0.07 * Math.sin(k * 5.6 + i * 1.7)
        + cardH * 0.02 * Math.sin(k * 13.1 + i);
    }

    drawRope(c, i) {
      const rope = this.rope, stroke = this.stroke, cardW = this.cardW;
      rope.reset();
      const step = cardW / 48;
      for (let x = -step; x <= cardW + step; x += step) {
        const y = this.ropeY(i, x);
        if (x < 0) rope.moveTo(x, y);
        else rope.lineTo(x, y);
      }
      const w = this.cardH * (i === 0 ? 0.02 : i === 1 ? 0.032 : 0.016);
      stroke.setStrokeWidth(w);
      stroke.setColor(ROPE[i]);
      c.drawPath(rope, stroke);
      if (i === 1) {
        // The braided rope's light top edge.
        stroke.setColor(0xFFC9A47A);
        stroke.setAlpha(170);
        stroke.setStrokeWidth(w * 0.25);
        c.save();
        c.translate(0, -w * 0.28);
        c.drawPath(rope, stroke);
        c.restore();
        stroke.setAlpha(255);
      }
    }

    drawCaption(c, i, last) {
      const U = this.U, cardW = this.cardW, cardH = this.cardH;
      const paint = this.paint, textPaint = this.textPaint, oval = this.oval;
      const classic = i === 0;
      if (!classic) {
        paint.setShader(this.captionShade);
        c.drawRect(0, 0, cardW, cardH, paint);
        paint.setShader(null);
      }
      const x = cardW * 0.06;
      textPaint.setTextAlign(Paint.Align.LEFT);

      textPaint.setTypeface(this.medium);
      textPaint.setLetterSpacing(0.25);
      textPaint.setTextSize(Math.min(U * 0.03, cardH * 0.065));
      textPaint.setColor(classic ? CLASSIC_INK_SOFT : 0xD9FFFFFF);
      c.drawText(LABEL[i], x, cardH * 0.64, textPaint);

      textPaint.setTypeface(this.bold);
      textPaint.setLetterSpacing(0.02);
      textPaint.setTextSize(Math.min(U * 0.075, cardH * 0.15));
      textPaint.setColor(classic ? CLASSIC_INK : 0xFFFFFFFF);
      c.drawText(NAME[i], x, cardH * 0.8, textPaint);

      textPaint.setTypeface(this.light);
      textPaint.setLetterSpacing(0.01);
      textPaint.setTextSize(Math.min(U * 0.033, cardH * 0.07));
      textPaint.setColor(classic ? CLASSIC_INK_SOFT : 0xCCFFFFFF);
      c.drawText(SUBTITLE[i], x, cardH * 0.91, textPaint);

      if (last) {
        textPaint.setTypeface(this.bold);
        textPaint.setLetterSpacing(0.15);
        const size = Math.min(U * 0.024, cardH * 0.055);
        textPaint.setTextSize(size);
        const tw = textPaint.measureText('LAST PLAYED');
        const px = cardW * 0.05, py = cardH * 0.08, ph = size * 2;
        oval.set(px, py, px + tw + size * 1.4, py + ph);
        paint.setColor(GOLD);
        c.drawRoundRect(oval, ph / 2, ph / 2, paint);
        textPaint.setColor(0xFF2A1A05);
        c.drawText('LAST PLAYED', px + size * 0.8, py + ph * 0.68, textPaint);
      }
    }
  }

  // ---------------------------------------------------------------- easing

  function easeOut(x) {
    x = Math.max(0, Math.min(1, x));
    const k = 1 - x;
    return 1 - k * k * k;
  }

  function easeInOut(x) {
    x = Math.max(0, Math.min(1, x));
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  window.MenuView = MenuView;
})();
