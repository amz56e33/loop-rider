// Port of SpaceScenery.java.
//
// Deep space behind the rope: a navy sky, three layers of slowly drifting, twinkling stars,
// an occasional shooting star and, only now and then, a far-away star that explodes: it
// brightens, flashes, and leaves a small coloured cloud that slowly fades. The sky stays
// empty almost all the time.
//
// Sizes, lengths and speeds follow the screen's size unit U (see unitOf in shared.js), which is
// the width on a phone: a wide screen shows more stars rather than bigger ones. Positions across
// the screen follow the width W.
(() => {
  'use strict';

  const SKY_TOP = 0xFF0B1033, SKY_BOT = 0xFF1E2A66;
  const INK = 0xFFFFFFFF, INK_SOFT = 0xFFA9B4D6;

  /** Star layers, far to near: count (on a phone), size (× U), drift speed (× U per second), brightness. */
  const COUNT = [110, 55, 18];
  const SIZE = [0.0017, 0.003, 0.0047];
  const DRIFT = [0.006, 0.014, 0.028];
  const PARALLAX = [0.01, 0.025, 0.05];
  const BRIGHT = [0.4, 0.65, 0.95];

  const MAX_SHOTS = 2;

  // A far star explodes, now and then.
  const NOVA_TIME = 11;     // the whole event, in seconds
  const NOVA_BURST = 2.2;   // the star shines this long, then bursts
  const NOVA_COLORS = [0xFFFF6EAA, 0xFF6EDCFF, 0xFFFFC36E, 0xFFAF7DFF];

  /** new float[n][m] */
  function floats(n, m) {
    const a = new Array(n);
    for (let i = 0; i < n; i++) a[i] = new Float32Array(m);
    return a;
  }

  function unitGlow(color) {
    return new RadialGradient(0, 0, 1, color, color & 0x00FFFFFF, Shader.TileMode.CLAMP);
  }

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /** A star: {x 0..1, y 0..1, size factor, phase}. */
  function placeStar(s, rnd) {
    s[0] = rnd.nextFloat();
    s[1] = rnd.nextFloat();
    s[2] = 0.6 + rnd.nextFloat() * 0.6;
    s[3] = rnd.nextFloat() * 6.28;
  }

  /** Extra stars of layer l for a screen wider than a phone, always the same ones. */
  function moreStars(n, l) {
    const rnd = new JRandom(101 + l), a = floats(n, 4);
    for (const s of a) placeStar(s, rnd);
    return a;
  }

  class SpaceScenery extends Scenery {
    constructor() {
      super();
      this.rnd = new JRandom(7);
      this.paint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.tail = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.stars = new Array(3);   // {x 0..1, y 0..1, size factor, phase}
      this.offset = new Float32Array(3);
      /** Shooting stars: {startX, startY, angle, speed, length, age, duration}; age < 0 = idle. */
      this.shots = floats(MAX_SHOTS, 7);

      this.W = 1;
      this.H = 1;
      this.U = 1;   // the size unit, see resize
      this.sky = null;
      this.time = 0;
      this.nextShot = 1.5;

      this.novaShade = new Array(NOVA_COLORS.length);
      /** The coloured cloud: {angle, distance jitter, size, colour index} per puff. */
      this.novaPuffs = floats(30, 4);
      this.add = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.spike = new Paint(Paint.ANTI_ALIAS_FLAG);
      /** Seconds into the event, or -1 when the sky is quiet. Position in W and H units. */
      this.novaAge = -1;
      this.novaX = 0;
      this.novaY = 0;
      this.nextNova = 0;

      const rnd = this.rnd;
      this.paint.setStyle(Paint.Style.FILL);
      this.tail.setStyle(Paint.Style.STROKE);
      this.tail.setStrokeCap(Paint.Cap.ROUND);
      for (let l = 0; l < 3; l++) {
        this.stars[l] = floats(COUNT[l], 4);
        for (const s of this.stars[l]) placeStar(s, rnd);
      }
      this.phoneStars = this.stars.slice();
      for (const s of this.shots) s[5] = -1;

      // Light that adds up like real light, from unit-sized gradients drawn scaled.
      const plus = new PorterDuffXfermode(PorterDuff.Mode.ADD);
      this.add.setXfermode(plus);
      this.spike.setXfermode(plus);
      this.spike.setStyle(Paint.Style.STROKE);
      for (let i = 0; i < NOVA_COLORS.length; i++) this.novaShade[i] = unitGlow(NOVA_COLORS[i]);
      this.novaWhite = unitGlow(0xFFFFFFFF);
      this.novaBlue = unitGlow(0xFFC8DCFF);
      this.novaSpike = new LinearGradient(-1, 0, 1, 0, [0x00DCEBFF, 0xFFDCEBFF, 0x00DCEBFF],
        null, Shader.TileMode.CLAMP);
      this.nextNova = 20 + rnd.nextFloat() * 10;
    }

    /**
     * @param unit the size unit (unitOf(w, h) in the game); the menu's card previews leave it out,
     *     and then it is the width, as on a phone.
     */
    resize(w, h, unit = w) {
      this.W = Math.max(1, Math.trunc(w));   // ints, like the Java fields
      this.H = Math.max(1, Math.trunc(h));
      this.U = Math.max(1, Math.min(this.W, unit));
      this.sky = new LinearGradient(0, 0, 0, this.H, SKY_TOP, SKY_BOT, Shader.TileMode.CLAMP);
      // A screen wider than a phone gets more stars, as dense as on a phone. The extra ones come
      // from their own random numbers, so they never change the rest of the sky.
      for (let l = 0; l < 3; l++) {
        const n = Math.max(COUNT[l], Math.round(COUNT[l] * this.W / this.U));
        if (this.stars[l].length === n) continue;
        this.stars[l] = n === COUNT[l] ? this.phoneStars[l] : this.phoneStars[l].concat(moreStars(n - COUNT[l], l));
      }
    }

    // ---------------------------------------------------------------- getters for the game

    ink() { return INK | 0; }
    inkSoft() { return INK_SOFT | 0; }
    night() { return 1; }
    rain() { return 0; }
    snow() { return 0; }

    // ---------------------------------------------------------------- update

    /** @param scroll how fast the game world moves, in pixels per second */
    update(dt, scroll) {
      const W = this.W, rnd = this.rnd;
      const u = this.U / W;   // DRIFT is in units per second, the offsets in widths
      this.time += dt;
      for (let l = 0; l < 3; l++) {
        this.offset[l] = (this.offset[l] + (DRIFT[l] * u + PARALLAX[l] * scroll / W) * dt) % 1;
      }

      this.nextShot -= dt;
      if (this.nextShot <= 0) {
        for (const s of this.shots) {
          if (s[5] >= 0) continue;
          s[0] = 0.35 + rnd.nextFloat() * 0.75;      // start x (× W)
          s[1] = rnd.nextFloat() * 0.42;             // start y (× H)
          s[2] = 0.42 + rnd.nextFloat() * 0.25;      // angle below horizontal, going left
          s[3] = 1.15 + rnd.nextFloat() * 0.6;       // speed (× U per second)
          s[4] = 0.2 + rnd.nextFloat() * 0.16;       // tail length (× U)
          s[5] = 0;
          s[6] = 0.9 + rnd.nextFloat() * 0.6;        // lifetime in seconds
          break;
        }
        this.nextShot = 1.8 + rnd.nextFloat() * 3.5;
      }
      for (const s of this.shots) {
        if (s[5] < 0) continue;
        s[5] += dt;
        if (s[5] >= s[6]) s[5] = -1;
      }

      // Only now and then: the first after 20-30 s, then one every 30-45 s.
      if (this.novaAge < 0) {
        this.nextNova -= dt;
        if (this.nextNova <= 0) {
          this.novaAge = 0;
          this.novaX = 0.5 + rnd.nextFloat() * 0.35;
          this.novaY = 0.08 + rnd.nextFloat() * 0.22;     // high in the sky, away from the ring
          for (const p of this.novaPuffs) {
            p[0] = rnd.nextFloat() * 6.2832;
            p[1] = rnd.nextFloat();
            p[2] = 0.18 + rnd.nextFloat() * 0.25;
            p[3] = rnd.nextInt(NOVA_COLORS.length);
          }
        }
      } else {
        this.novaAge += dt;
        this.novaX -= (DRIFT[0] * u + PARALLAX[0] * scroll / W) * dt;   // it drifts with the far stars
        if (this.novaAge >= NOVA_TIME) {
          this.novaAge = -1;
          this.nextNova = 30 + rnd.nextFloat() * 15;
        }
      }
    }

    // ---------------------------------------------------------------- drawing

    drawBackground(c) {
      const paint = this.paint, W = this.W, H = this.H;
      paint.setShader(this.sky);
      c.drawRect(0, 0, W, H, paint);
      paint.setShader(null);

      paint.setColor(0xFFFFFFFF);
      for (let l = 0; l < 3; l++) {
        const base = SIZE[l] * this.U;
        for (const s of this.stars[l]) {
          const x = ((s[0] - this.offset[l]) % 1 + 1) % 1 * W;
          const tw = 0.55 + 0.45 * Math.sin(this.time * 1.3 + s[3]);
          paint.setAlpha(Math.trunc(255 * BRIGHT[l] * tw));
          c.drawCircle(x, s[1] * H, base * s[2], paint);
        }
      }
      paint.setAlpha(255);

      this.drawNova(c);
      for (const s of this.shots) if (s[5] >= 0) this.drawShot(c, s);
    }

    /** A far star explodes: it shines, flashes with a cross of light, and leaves a fading cloud. */
    drawNova(c) {
      if (this.novaAge < 0) return;
      const W = this.W, H = this.H, U = this.U;
      const k = this.novaAge;
      const ea = Math.min(clamp(k / 0.8), clamp((NOVA_TIME - k) / 1.2));
      const x = this.novaX * W, y = this.novaY * H, d = k - NOVA_BURST;
      if (d < 0) {
        const b = clamp(1 + d);   // it brightens in the last second before bursting
        this.glow(c, this.novaBlue, x, y, U * (0.012 + 0.03 * b), 0.5 * ea);
        this.dot(c, x, y, Math.max(1, U * 0.003), 0xFFFFFFFF, ea);
        return;
      }
      if (d < 1) {
        this.glow(c, this.novaWhite, x, y, U * (0.04 + 0.16 * d), 0.8 * (1 - d) * ea);
        this.drawSpikes(c, x, y, U * 0.12 * (1 - d), 0.8 * (1 - d) * ea);
      }
      const r = U * (0.015 + 0.07 * (1 - Math.exp(-d * 0.5)));
      const fa = clamp(1 - (d - 1) / 6) * clamp(d / 0.5) * ea;
      for (const p of this.novaPuffs) {
        const rr = r * (0.85 + p[1] * 0.3);
        this.glow(c, this.novaShade[Math.trunc(p[3])], x + Math.cos(p[0]) * rr,
          y + Math.sin(p[0]) * rr * 0.9, r * p[2], 0.14 * fa);
      }
      this.dot(c, x, y, Math.max(1, U * 0.003), 0xFFD2E6FF, 0.5 * fa);
    }

    glow(c, shade, x, y, r, a) {
      if (r <= 0 || a <= 0.004) return;
      c.save();
      c.translate(x, y);
      c.scale(r, r);
      this.add.setShader(shade);
      this.add.setAlpha(Math.trunc(255 * Math.min(1, a)));
      c.drawCircle(0, 0, 1, this.add);
      c.restore();
    }

    drawSpikes(c, x, y, len, a) {
      if (len <= 0 || a <= 0.004) return;
      const spike = this.spike;
      spike.setShader(this.novaSpike);
      spike.setAlpha(Math.trunc(255 * Math.min(1, a)));
      spike.setStrokeWidth(Math.max(1, this.U * 0.0033));
      for (let i = 0; i < 2; i++) {
        c.save();
        c.translate(x, y);
        c.rotate(i * 90);
        c.scale(len, 1);
        c.drawLine(-1, 0, 1, 0, spike);
        c.restore();
      }
    }

    dot(c, x, y, r, color, a) {
      if (a <= 0.004) return;
      const add = this.add;
      add.setShader(null);
      add.setColor(color);
      add.setAlpha(Math.trunc(255 * Math.min(1, a)));
      c.drawCircle(x, y, r, add);
    }

    drawShot(c, s) {
      const paint = this.paint, tail = this.tail, W = this.W, H = this.H, U = this.U;
      const p = s[5] / s[6];
      const fade = Math.sin(p * Math.PI);
      const d = s[3] * U * s[5];
      const cos = Math.cos(s[2]), sin = Math.sin(s[2]);
      const hx = s[0] * W - cos * d, hy = s[1] * H + sin * d;
      const tx = hx + cos * s[4] * U, ty = hy - sin * s[4] * U;
      const a = Math.trunc(255 * fade);
      tail.setShader(new LinearGradient(hx, hy, tx, ty,
        [(a << 24) | 0xFFFFFF, (Math.trunc(a * 0.5) << 24) | 0xC8E1FF, 0x00C8E1FF],
        [0, 0.3, 1], Shader.TileMode.CLAMP));
      tail.setStrokeWidth(Math.max(2, U * 0.006));
      c.drawLine(hx, hy, tx, ty, tail);
      tail.setShader(null);
      paint.setColor(0xFFFFFFFF);
      paint.setAlpha(a);
      c.drawCircle(hx, hy, U * 0.005, paint);
      paint.setAlpha(Math.trunc(a * 0.25));
      c.drawCircle(hx, hy, U * 0.014, paint);
      paint.setAlpha(255);
    }

    /** Space has no weather. */
    drawWeather(c) { }
  }

  window.SpaceScenery = SpaceScenery;
})();
