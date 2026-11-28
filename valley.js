// Port of ValleyScenery.java.
//
// The calm, slowly moving world behind the rope: sky, sun or moon, stars, clouds, four layers
// of mountains and hills with mist between them, and the weather (clear, snow or rain).
// When it snows the valley turns to winter: snowy peaks over bare rock, white hills with soft
// drifts, snow on the trees and no grass. Snow also settles slowly on the ring and rope, and
// rain soaks the rope; snowDepth() and wetness() tell the game how much.
//
// Time of day and weather follow a fixed cycle of scenes that blend into each other slowly.
//
// Sizes, spacings and speeds follow the screen's size unit U (see unitOf in shared.js), which is
// the width on a phone: a wide screen shows more hills, trees, clouds and stars rather than bigger
// ones. Positions across the screen (the sun, the moon, where things appear) follow the width W.
//
// Note: in Java the fields night, snowDepth, rain and snow sit beside methods of the same names;
// in JavaScript they would hide the methods, so here they are _night, _snowDepth, rainDrops and
// snowFlakes.
(() => {
  'use strict';

  const lerp = Scenery.lerp, smooth = Scenery.smooth, mix = Scenery.mix;
  /** Java float rounding, used where the Android code's float maths changes a count or a hash. */
  const f32 = Math.fround;

  // ------------------------------------------------------------------ palettes

  const MORNING = 0, DAY = 1, SUNSET = 2, DUSK = 3, NIGHT = 4;
  const CLEAR = 0, SNOW = 1, RAIN = 2;

  // Colour slots in a palette.
  const SKY_TOP = 0, SKY_BOT = 1, SUN = 2, L0 = 3, L1 = 4, L2 = 5, L3 = 6,
    MIST = 7, INK = 8, INK_SOFT = 9, NC = 10;

  /** Colours per time of day, far mountains (L0) to near hills (L3). */
  const TOD = [
    // MORNING: clear light-blue sky warming to cream, fresh green hills
    [0xFF7CC0E8, 0xFFFBF0D8, 0xFFFFF1CC, 0xFFA6CAD4, 0xFF9ACB9C, 0xFF78BD6E, 0xFF55A852,
      0xFFF5F0DE, 0xFF22324A, 0xFF4F6480],
    // DAY: deep "big sky" blue over a green valley
    [0xFF3F9FE2, 0xFFDDF1F3, 0xFFFFF8DC, 0xFF92C1D6, 0xFF8CCB9C, 0xFF6CBD6E, 0xFF4AA852,
      0xFFE4F3F1, 0xFF1F2C44, 0xFF3F5878],
    // SUNSET: peach sky, warm olive-green hills
    [0xFFE99A84, 0xFFFFE3BC, 0xFFFFE2AE, 0xFFD6A69C, 0xFFB6A37F, 0xFF8FA25E, 0xFF6C8F48,
      0xFFFAD9B8, 0xFF3A2C3C, 0xFF7A5E6C],
    // DUSK: violet-blue sky with a pink horizon
    [0xFF5565A6, 0xFFEAB4B6, 0xFFFFD9C6, 0xFF9D95BA, 0xFF7E8AA6, 0xFF5E8278, 0xFF476C5E,
      0xFFC9A9B9, 0xFFF6F1EA, 0xFFE0D6E0],
    // NIGHT: rich blue, never black
    [0xFF1A2A5E, 0xFF3D5A92, 0xFFF3F0E0, 0xFF3E5584, 0xFF34507C, 0xFF2C566A, 0xFF224A56,
      0xFF4A6494, 0xFFF0EEE6, 0xFFB3BED6],
  ];

  /** Per time of day: sun x, sun y (fractions of the screen), sun alpha, moon alpha, night amount. */
  const TOD_F = [
    [0.80, 0.44, 1.0, 0.0, 0.0],
    [0.76, 0.35, 1.0, 0.0, 0.0],
    [0.70, 0.46, 1.0, 0.0, 0.1],
    [0.72, 0.56, 0.55, 0.35, 0.6],
    [0.72, 0.80, 0.0, 1.0, 1.0],
  ];

  /** The order the scenes play in: {time of day, weather}. Loops forever. */
  const SCENES = [
    [MORNING, CLEAR], [DAY, CLEAR], [DAY, SNOW], [SUNSET, CLEAR],
    [DUSK, RAIN], [NIGHT, CLEAR], [NIGHT, SNOW], [MORNING, RAIN],
  ];
  const SCENE_TIME = 32;   // seconds per scene
  const BLEND_TIME = 9;    // seconds spent blending into the next one

  // ------------------------------------------------------------------ landscape layers

  const LAYERS = 4, POINTS = 24;
  const BASE = [0.60, 0.69, 0.80, 0.93];       // × H
  const AMP = [0.20, 0.13, 0.075, 0.05];       // × H
  const SPACING = [0.21, 0.16, 0.32, 0.45];    // × U
  const PARALLAX = [0.05, 0.12, 0.3, 0.6];
  const SHARP = [true, true, false, false];
  const TREE = [0, 0.024, 0.055, 0.12];        // tree height × U
  const TREE_COUNT = [0, 60, 72, 36];
  const MIST_ALPHA = [0.26, 0.2, 0.13];
  /** Grass blade height on the two nearest layers, × U (0 = no grass). */
  const GRASS = [0, 0, 0.012, 0.022];
  /** Winter colours of the four layers, far to near: by day and at night. */
  const WINTER_DAY = [0xFFC4D6E4, 0xFFD9E5EE, 0xFFEAF1F6, 0xFFF7FAFC];
  const WINTER_NIGHT = [0xFF55668C, 0xFF66779C, 0xFF7A8AAE, 0xFF93A2C2];

  // ------------------------------------------------------------------ sky details and weather

  /** How many of each on a phone; a wider screen gets proportionally more (see resize). */
  const STARS = 70, CLOUDS = 6, RAIN_DROPS = 170, SNOW_FLAKES = 180;

  /** new float[n][m] */
  function floats(n, m) {
    const a = new Array(n);
    for (let i = 0; i < n; i++) a[i] = new Float32Array(m);
    return a;
  }

  class ValleyScenery extends Scenery {
    constructor() {
      super();
      this.heights = floats(LAYERS, POINTS);
      /** Trees per layer: {position in points, size factor, round (1) or pine (0)}. */
      this.trees = new Array(LAYERS);
      this.offset = new Float32Array(LAYERS);

      this.stars = floats(STARS, 4);             // x, y (fractions), size, phase
      this.clouds = floats(CLOUDS, 4);           // x px, y fraction, scale, speed
      this.rainDrops = floats(RAIN_DROPS, 4);    // x, y, length, speed
      this.snowFlakes = floats(SNOW_FLAKES, 5);  // x, y, radius, speed, phase

      // ---------------------------------------------------------------- state
      this.W = 0;
      this.H = 0;
      this.U = 0;               // the size unit, see resize
      this.clock = 0;           // seconds of scenery time, drives the scene cycle
      this.time = 0;            // for twinkles, sway and rays
      this.col = new Int32Array(NC);
      this.sunX = 0; this.sunY = 0; this.sunA = 0; this.moonA = 0;
      this._night = 0; this.rainW = 0; this.snowW = 0;
      this._snowDepth = 0; this.wet = 0;
      /** Winter colours for this moment (they follow the time of day). */
      this.snowC = 0; this.shadowC = 0; this.pineC = 0; this.crownC = 0; this.trunkC = 0;

      this.rnd = new JRandom(11);
      this.paint = new Paint(Paint.ANTI_ALIAS_FLAG);
      this.path = new Path();
      this.path2 = new Path();
      this.snowShade = new Array(LAYERS).fill(null);

      // Cached shaders, rebuilt only when their colours or positions change.
      this.skyShader = null;
      this.skyKeyA = 0; this.skyKeyB = 0;
      this.mistShader = [null, null, null];
      this.mistKey = new Int32Array(3);
      this.sunGlow = null; this.sunRays = null;
      this.sunKeyX = -1; this.sunKeyY = -1;
      this.sunKeyC = 0;

      const rnd = this.rnd;
      this.paint.setStyle(Paint.Style.FILL);
      for (let i = 0; i < LAYERS; i++) {
        for (let k = 0; k < POINTS; k++) {
          const r = rnd.nextFloat();
          if (SHARP[i]) {
            // Alternate peaks and valleys for crisp, angular mountains.
            this.heights[i][k] = (k % 2 === 0) ? 0.5 + 0.5 * r : 0.08 + 0.32 * r;
          } else {
            this.heights[i][k] = 0.15 + 0.85 * r;
          }
        }
        const n = TREE_COUNT[i];
        this.trees[i] = floats(n, 3);
        let t = 0;
        while (t < n) {
          // Trees grow in little groups.
          const centre = rnd.nextFloat() * POINTS;
          const group = 1 + rnd.nextInt(4);
          for (let g = 0; g < group && t < n; g++, t++) {
            this.trees[i][t][0] = (centre + (rnd.nextFloat() - 0.5) * 0.9 + POINTS) % POINTS;
            this.trees[i][t][1] = 0.65 + rnd.nextFloat() * 0.5;
            // Near hills get a mix of round leafy trees and pines.
            this.trees[i][t][2] = (i >= 2 && rnd.nextFloat() < 0.55) ? 1 : 0;
          }
        }
      }
      for (const s of this.stars) placeStar(s, rnd);
      this.phoneStars = this.stars;
    }

    /**
     * @param unit the size unit (unitOf(w, h) in the game); the menu's card previews leave it out,
     *     and then it is the width, as on a phone.
     */
    resize(w, h, unit = w) {
      this.W = Math.trunc(w);   // ints, like the Java fields
      this.H = Math.trunc(h);
      this.U = Math.min(this.W, unit);
      const W = this.W, H = this.H, U = this.U;
      // A screen wider than a phone gets more stars, clouds, drops and flakes, as dense as on a
      // phone. The extra stars come from their own random numbers, so they never change the rest.
      const wide = U > 0 ? W / U : 1;
      const count = (n) => Math.max(n, Math.round(n * wide));
      const nStars = count(STARS);
      if (this.stars.length !== nStars) {
        this.stars = nStars === STARS ? this.phoneStars : this.phoneStars.concat(moreStars(nStars - STARS));
      }
      if (this.clouds.length !== count(CLOUDS)) this.clouds = floats(count(CLOUDS), 4);
      if (this.rainDrops.length !== count(RAIN_DROPS)) this.rainDrops = floats(count(RAIN_DROPS), 4);
      if (this.snowFlakes.length !== count(SNOW_FLAKES)) this.snowFlakes = floats(count(SNOW_FLAKES), 5);
      for (const cl of this.clouds) {
        cl[0] = this.rnd.nextFloat() * W * 1.4;
        cl[1] = this.cloudY();
        cl[2] = 0.7 + this.rnd.nextFloat() * 0.8;
        cl[3] = 0.6 + this.rnd.nextFloat() * 0.8;
      }
      for (const d of this.rainDrops) this.respawnRain(d, true);
      for (const f of this.snowFlakes) this.respawnSnow(f, true);
      this.skyShader = null;
      this.sunGlow = null;
      for (let i = 0; i < 3; i++) this.mistShader[i] = null;
      // Soft blue shading that deepens down each snowy hill.
      for (let i = 2; i < LAYERS; i++) {
        this.snowShade[i] = new LinearGradient(0, H * (BASE[i] - AMP[i]), 0, H * (BASE[i] + 0.07),
          0x006F86A8, 0x456F86A8, Shader.TileMode.CLAMP);
      }
      this.update(0, 0);
    }

    // ---------------------------------------------------------------- getters for the game

    ink() { return this.col[INK]; }
    inkSoft() { return this.col[INK_SOFT]; }
    night() { return this._night; }
    rain() { return this.rainW; }
    snow() { return this.snowW; }
    snowDepth() { return this._snowDepth; }
    wetness() { return this.wet; }

    // ---------------------------------------------------------------- update

    /** @param scroll how fast the game world moves, in pixels per second */
    update(dt, scroll) {
      const W = this.W, H = this.H, U = this.U, col = this.col, rnd = this.rnd;
      this.clock += dt;
      this.time += dt;

      // Where we are in the scene cycle, and how far into the blend to the next scene.
      const n = SCENES.length;
      const idx = Math.trunc(this.clock / SCENE_TIME) % n;
      const into = this.clock % SCENE_TIME;
      const f = smooth((into - (SCENE_TIME - BLEND_TIME)) / BLEND_TIME);
      const a = SCENES[idx], b = SCENES[(idx + 1) % n];

      const pa = TOD[a[0]], pb = TOD[b[0]];
      const fa = TOD_F[a[0]], fb = TOD_F[b[0]];
      for (let i = 0; i < NC; i++) col[i] = mix(pa[i], pb[i], f);
      this.sunX = lerp(fa[0], fb[0], f) * W;
      this.sunY = lerp(fa[1], fb[1], f) * H;
      this.sunA = lerp(fa[2], fb[2], f);
      this.moonA = lerp(fa[3], fb[3], f);
      this._night = lerp(fa[4], fb[4], f);
      this.rainW = lerp(a[1] === RAIN ? 1 : 0, b[1] === RAIN ? 1 : 0, f);
      this.snowW = lerp(a[1] === SNOW ? 1 : 0, b[1] === SNOW ? 1 : 0, f);
      const night = this._night, rainW = this.rainW, snowW = this.snowW;

      // Weather tints: rain greys everything; snow turns the whole valley to winter.
      const rainTint = mix(0xFF8A98A6, 0xFF2A3550, night);
      const snowSky = mix(0xFFDCE3E6, 0xFF5A6684, night);
      for (let i = SKY_TOP; i <= MIST; i++) {
        if (i === SUN) continue;
        col[i] = mix(col[i], rainTint, 0.3 * rainW);
      }
      col[SKY_TOP] = mix(col[SKY_TOP], snowSky, 0.3 * snowW);
      col[SKY_BOT] = mix(col[SKY_BOT], snowSky, 0.3 * snowW);
      col[MIST] = mix(col[MIST], snowSky, 0.3 * snowW);
      for (let i = 0; i < LAYERS; i++) {
        col[L0 + i] = mix(col[L0 + i], mix(WINTER_DAY[i], WINTER_NIGHT[i], night), snowW);
      }
      this.snowC = mix(0xFFF8FBFD, 0xFFC9D3E8, night);
      this.shadowC = mix(0xFF9BB2CC, 0xFF4E5E88, night);
      this.pineC = mix(0xFF3B6460, 0xFF24384F, night);
      this.crownC = mix(0xFF41665A, 0xFF2A3D55, night);
      this.trunkC = mix(0xFF6B5B55, 0xFF3A3F55, night);

      // Snow settles slowly on the ring and rope while it snows (about 20 s to the full
      // depth) and melts once it stops; rain soaks the rope in a few seconds and it dries slowly.
      if (snowW > 0.5) this._snowDepth = Math.min(1, this._snowDepth + dt * (snowW - 0.5) * 2 / 20);
      else this._snowDepth = Math.max(0, this._snowDepth - dt / 8);
      if (rainW > 0.3) this.wet = Math.min(1, this.wet + dt * rainW / 5);
      else this.wet = Math.max(0, this.wet - dt / 12);
      this.sunA *= 1 - 0.85 * rainW - 0.45 * snowW;
      this.moonA *= 1 - 0.8 * rainW - 0.4 * snowW;

      // Landscape: each layer slides at its own speed, plus a slow drift on the menus.
      for (let i = 0; i < LAYERS; i++) {
        const period = POINTS * SPACING[i] * U;
        this.offset[i] = (this.offset[i] + (scroll + U * 0.05) * PARALLAX[i] * dt) % period;
      }

      for (const c of this.clouds) {
        c[0] -= (U * 0.012 * c[3] + scroll * 0.03) * dt;
        if (c[0] < -U * 0.5) {
          c[0] = W * (1.1 + rnd.nextFloat() * 0.4);
          c[1] = this.cloudY();
        }
      }

      const rainN = Math.round(this.rainDrops.length * rainW);
      for (let i = 0; i < rainN; i++) {
        const d = this.rainDrops[i];
        d[1] += d[3] * dt;
        d[0] -= (d[3] * 0.16 + scroll * 0.4) * dt;
        if (d[1] - d[2] > H || d[0] < -U * 0.1) this.respawnRain(d, false);
      }
      const snowN = Math.round(this.snowFlakes.length * snowW);
      for (let i = 0; i < snowN; i++) {
        const s = this.snowFlakes[i];
        const depth = s[2] / (U * 0.008);
        s[1] += s[3] * dt;
        s[0] += (Math.sin(this.time * 1.1 + s[4]) * U * 0.04 - scroll * 0.3 * depth) * dt;
        if (s[1] - s[2] > H || s[0] < -U * 0.05) this.respawnSnow(s, false);
      }
    }

    /** Clouds float either at the very top or below the title, never behind the text. */
    cloudY() {
      return this.rnd.nextBoolean() ? 0.02 + this.rnd.nextFloat() * 0.05 : 0.42 + this.rnd.nextFloat() * 0.08;
    }

    respawnRain(d, anywhere) {
      const W = this.W, H = this.H, rnd = this.rnd;
      d[2] = H * (0.025 + rnd.nextFloat() * 0.03);
      d[3] = H * (1.1 + rnd.nextFloat() * 0.5);
      d[0] = rnd.nextFloat() * W * 1.3;
      d[1] = anywhere ? rnd.nextFloat() * H : -d[2] - rnd.nextFloat() * H * 0.2;
    }

    respawnSnow(s, anywhere) {
      const W = this.W, H = this.H, U = this.U, rnd = this.rnd;
      s[2] = U * (0.003 + rnd.nextFloat() * rnd.nextFloat() * 0.007);
      s[3] = H * (0.04 + 0.09 * s[2] / (U * 0.008)) * (0.8 + rnd.nextFloat() * 0.4);
      s[0] = rnd.nextFloat() * W * 1.2;
      s[1] = anywhere ? rnd.nextFloat() * H : -s[2] - rnd.nextFloat() * H * 0.1;
      s[4] = rnd.nextFloat() * 6.28;
    }

    // ---------------------------------------------------------------- drawing

    /** Everything behind the rope and the ring. */
    drawBackground(c) {
      const paint = this.paint, col = this.col;
      // Sky
      if (this.skyShader === null || this.skyKeyA !== col[SKY_TOP] || this.skyKeyB !== col[SKY_BOT]) {
        this.skyKeyA = col[SKY_TOP];
        this.skyKeyB = col[SKY_BOT];
        this.skyShader = new LinearGradient(0, 0, 0, this.H * 0.68, this.skyKeyA, this.skyKeyB, Shader.TileMode.CLAMP);
      }
      paint.setShader(this.skyShader);
      c.drawRect(0, 0, this.W, this.H, paint);
      paint.setShader(null);

      this.drawStars(c);
      this.drawMoon(c);
      this.drawSun(c);
      this.drawClouds(c);

      for (let i = 0; i < LAYERS; i++) {
        this.drawLayer(c, i);
        if (i < 3) this.drawMist(c, i);
      }
    }

    /** Falling rain or snow, drawn over the game but under the score. */
    drawWeather(c) {
      const paint = this.paint, U = this.U;
      const rainN = Math.round(this.rainDrops.length * this.rainW);
      if (rainN > 0) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(Math.max(1.5, U * 0.0028));
        paint.setColor(mix(0xFFFFFFFF, 0xFFB8C6D9, this._night));
        paint.setAlpha(Math.trunc(110 * Math.min(1, this.rainW * 1.5)));
        for (let i = 0; i < rainN; i++) {
          const d = this.rainDrops[i];
          c.drawLine(d[0], d[1], d[0] + d[2] * 0.16, d[1] - d[2], paint);
        }
        paint.setStyle(Paint.Style.FILL);
      }
      const snowN = Math.round(this.snowFlakes.length * this.snowW);
      if (snowN > 0) {
        paint.setColor(mix(0xFFFFFFFF, 0xFFDDE4F2, this._night));
        for (let i = 0; i < snowN; i++) {
          const s = this.snowFlakes[i];
          paint.setAlpha(Math.trunc(200 * Math.min(1, this.snowW * 1.5)));
          c.drawCircle(s[0], s[1], s[2], paint);
        }
      }
      paint.setAlpha(255);
    }

    drawStars(c) {
      const paint = this.paint, W = this.W, H = this.H;
      const a = this._night * (1 - this.rainW) * (1 - 0.7 * this.snowW);
      if (a <= 0.01) return;
      paint.setColor(0xFFFFFBEA);
      const base = this.U * 0.0035;
      for (const s of this.stars) {
        const tw = 0.55 + 0.45 * Math.sin(this.time * (1.2 + s[2]) + s[3]);
        paint.setAlpha(Math.trunc(230 * a * tw));
        c.drawCircle(s[0] * W, s[1] * H, base * s[2], paint);
      }
      paint.setAlpha(255);
    }

    drawMoon(c) {
      const paint = this.paint, moonA = this.moonA;
      if (moonA <= 0.01) return;
      const mx = this.W * 0.78, my = this.H * 0.37, r = this.U * 0.055;
      paint.setColor(0xFFF6F1DC);
      paint.setAlpha(Math.trunc(40 * moonA));
      c.drawCircle(mx, my, r * 2.4, paint);
      paint.setAlpha(Math.trunc(60 * moonA));
      c.drawCircle(mx, my, r * 1.5, paint);
      paint.setAlpha(Math.trunc(255 * moonA));
      c.drawCircle(mx, my, r, paint);
      paint.setAlpha(255);
    }

    drawSun(c) {
      const paint = this.paint, path = this.path, col = this.col, U = this.U, H = this.H;
      const sunX = this.sunX, sunY = this.sunY;
      if (this.sunA <= 0.01) return;
      if (this.sunGlow === null || this.sunKeyX !== sunX || this.sunKeyY !== sunY || this.sunKeyC !== col[SUN]) {
        this.sunKeyX = sunX;
        this.sunKeyY = sunY;
        this.sunKeyC = col[SUN];
        const sc = col[SUN] & 0x00FFFFFF;
        this.sunGlow = new RadialGradient(sunX, sunY, U * 0.62,
          [0xCC000000 | sc, 0x55000000 | sc, 0x00000000 | sc],
          [0, 0.3, 1], Shader.TileMode.CLAMP);
        this.sunRays = new RadialGradient(sunX, sunY, H * 0.95,
          [0x44000000 | sc, 0x00000000 | sc],
          null, Shader.TileMode.CLAMP);
      }
      const alpha = Math.trunc(255 * this.sunA);

      // Soft light rays turning very slowly.
      paint.setShader(this.sunRays);
      paint.setAlpha(alpha);
      const len = H * 0.95;
      for (let i = 0; i < 7; i++) {
        const a0 = (this.time * 1.6 + i * 51.4) * Math.PI / 180;
        const w = (4 + 3 * Math.sin(i * 1.7)) * Math.PI / 180;
        path.reset();
        path.moveTo(sunX, sunY);
        path.lineTo(sunX + Math.cos(a0) * len, sunY + Math.sin(a0) * len);
        path.lineTo(sunX + Math.cos(a0 + w) * len, sunY + Math.sin(a0 + w) * len);
        path.close();
        c.drawPath(path, paint);
      }

      paint.setShader(this.sunGlow);
      c.drawCircle(sunX, sunY, U * 0.62, paint);
      paint.setShader(null);
      paint.setColor(col[SUN]);
      paint.setAlpha(alpha);
      c.drawCircle(sunX, sunY, U * 0.07, paint);
      paint.setAlpha(255);
    }

    /** Fluffy white "big sky" clouds with a soft blue-grey shadow on their underside. */
    drawClouds(c) {
      const paint = this.paint, path = this.path, U = this.U, H = this.H;
      const night = this._night, rainW = this.rainW;
      const top = mix(mix(0xFFFFFFFF, 0xFF6A7DA8, night), mix(0xFF9AA5B2, 0xFF3A4560, night), rainW);
      const under = mix(top, mix(0xFFA9C2DC, 0xFF34446A, night), 0.55);
      const a = Math.min(1, (0.92 - 0.45 * night) + 0.1 * rainW);
      for (let pass = 0; pass < 2; pass++) {
        paint.setColor(pass === 0 ? under : top);
        paint.setAlpha(Math.trunc(255 * a));
        for (const cl of this.clouds) {
          const x = cl[0], y = cl[1] * H, s = U * 0.075 * cl[2];
          const dy = pass === 0 ? s * 0.16 : 0, dx = pass === 0 ? 0 : -s * 0.05;
          path.reset();
          path.addCircle(x + dx, y + dy, s, Path.Direction.CW);
          path.addCircle(x - s * 0.9 + dx, y + s * 0.35 + dy, s * 0.7, Path.Direction.CW);
          path.addCircle(x + s * 0.95 + dx, y + s * 0.3 + dy, s * 0.75, Path.Direction.CW);
          path.addCircle(x - s * 0.4 + dx, y - s * 0.55 + dy, s * 0.72, Path.Direction.CW);
          path.addCircle(x + s * 0.45 + dx, y - s * 0.7 + dy, s * 0.66, Path.Direction.CW);
          path.addCircle(x + s * 0.05 + dx, y - s * 1.15 + dy, s * 0.55, Path.Direction.CW);
          path.addRect(x - s * 1.55 + dx, y + s * 0.35 + dy, x + s * 1.65 + dx, y + s * 0.95 + dy, Path.Direction.CW);
          path.setFillType(Path.FillType.WINDING);
          c.drawPath(path, paint);
        }
      }
      paint.setAlpha(255);
    }

    /** Height of a layer's ridge at screen x. */
    ridge(i, sx) {
      const sp = SPACING[i] * this.U;
      let u = (this.offset[i] + sx) / sp;
      u = ((u % POINTS) + POINTS) % POINTS;
      const k = Math.trunc(u);
      const t = u - k;
      const h0 = this.heights[i][k % POINTS], h1 = this.heights[i][(k + 1) % POINTS];
      const h = SHARP[i] ? lerp(h0, h1, t) : lerp(h0, h1, (1 - Math.cos(t * Math.PI)) * 0.5);
      return this.H * (BASE[i] - AMP[i] * h);
    }

    drawLayer(c, i) {
      const paint = this.paint, path = this.path, path2 = this.path2, col = this.col;
      const W = this.W, H = this.H, U = this.U, snowW = this.snowW;
      const sp = SPACING[i] * U;
      path.reset();
      path.moveTo(-2, H + 2);
      if (SHARP[i]) {
        const k0 = Math.floor(this.offset[i] / sp);
        const k1 = Math.ceil((this.offset[i] + W) / sp) + 1;
        for (let k = k0; k <= k1; k++) {
          const x = k * sp - this.offset[i];
          const h = this.heights[i][((k % POINTS) + POINTS) % POINTS];
          path.lineTo(x, H * (BASE[i] - AMP[i] * h));
        }
      } else {
        // Samples as far apart as on a phone, so the hills stay as smooth on a wide screen.
        const step = f32(U / 40), end = f32(W + step);
        for (let x = -step; x <= end; x = f32(x + step)) path.lineTo(x, this.ridge(i, x));
      }
      path.lineTo(W + 2, H + 2);
      path.close();

      path.setFillType(Path.FillType.WINDING);
      if (SHARP[i] && snowW > 0.01) {
        this.drawWinterMountain(c, i, sp);
      } else {
        paint.setColor(col[L0 + i]);
        c.drawPath(path, paint);
        if (snowW > 0.01) this.drawSnowyHill(c, i);
      }

      // Pine trees standing on the ridge, a shade darker than their hill; dark green with
      // snow on them in winter.
      if (TREE[i] > 0) {
        path.reset();
        path2.reset();
        const snowy = snowW > 0.01;
        const period = POINTS * sp;
        for (const t of this.trees[i]) {
          if (t[2] === 1) continue;   // round trees are drawn separately
          const size = TREE[i] * U * t[1];
          let x = ((t[0] * sp - this.offset[i]) % period + period) % period;
          while (x + period <= W + size) x += period;   // a very wide screen can show it twice
          for (; x >= -size; x -= period) {
            if (x > W + size) continue;
            const base = this.ridge(i, x) + size * 0.12;
            path.moveTo(x, base - size);
            path.lineTo(x + size * 0.2, base);
            path.lineTo(x - size * 0.2, base);
            path.close();
            if (snowy) {
              // Snow on the tip, and a band of snow lower down on the near trees.
              const tip = i === 1 ? 0.65 : 0.58, tw = i === 1 ? 0.07 : 0.085;
              path2.moveTo(x, base - size);
              path2.lineTo(x + size * tw, base - size * tip);
              path2.lineTo(x - size * tw, base - size * tip);
              path2.close();
              if (i >= 2) {
                path2.moveTo(x - size * 0.17, base - size * 0.16);
                path2.lineTo(x, base - size * 0.44);
                path2.lineTo(x + size * 0.17, base - size * 0.16);
                path2.lineTo(x, base - size * 0.3);
                path2.close();
              }
            }
          }
        }
        path.setFillType(Path.FillType.WINDING);
        const summer = shade(col[L0 + i], i === 1 ? 0.95 : 0.84);
        const winter = i === 1 ? mix(this.pineC, col[L0 + i], 0.45) : this.pineC;
        paint.setColor(mix(summer, winter, snowW));
        c.drawPath(path, paint);
        if (snowy) {
          paint.setColor(this.snowC);
          paint.setAlpha(Math.trunc(255 * snowW));
          c.drawPath(path2, paint);
          paint.setAlpha(255);
        }
      }

      if (TREE[i] > 0 && i >= 2) this.drawRoundTrees(c, i, sp);
      if (GRASS[i] > 0) this.drawGrass(c, i);
    }

    /** Round, leafy trees: a short trunk and a few overlapping crowns with a sunlit top. */
    drawRoundTrees(c, i, sp) {
      const paint = this.paint, path2 = this.path2, W = this.W, U = this.U, snowW = this.snowW;
      const base = this.col[L0 + i];
      const trunk = mix(shade(base, 0.68), this.trunkC, snowW), crown = mix(shade(base, 0.86), this.crownC, snowW);
      const light = shade(base, 1.1);
      const period = POINTS * sp;
      for (const t of this.trees[i]) {
        if (t[2] === 0) continue;
        const size = TREE[i] * U * t[1] * 0.95;
        let x = ((t[0] * sp - this.offset[i]) % period + period) % period;
        while (x + period <= W + size) x += period;   // a very wide screen can show it twice
        for (; x >= -size; x -= period) {
          if (x > W + size) continue;
          const b = this.ridge(i, x) + size * 0.1;
          paint.setColor(trunk);
          c.drawRect(x - size * 0.05, b - size * 0.55, x + size * 0.05, b, paint);
          paint.setColor(crown);
          c.drawCircle(x, b - size * 0.75, size * 0.36, paint);
          c.drawCircle(x - size * 0.21, b - size * 0.57, size * 0.27, paint);
          c.drawCircle(x + size * 0.21, b - size * 0.6, size * 0.28, paint);
          if (snowW < 0.99) {
            paint.setColor(light);
            paint.setAlpha(Math.trunc(255 * (1 - snowW)));
            c.drawCircle(x - size * 0.08, b - size * 0.86, size * 0.19, paint);
            paint.setAlpha(255);
          }
          if (snowW > 0.01) {
            // Snow resting on top of the crown.
            path2.reset();
            path2.addCircle(x, b - size * 0.75, size * 0.36, Path.Direction.CW);
            path2.addCircle(x - size * 0.21, b - size * 0.57, size * 0.27, Path.Direction.CW);
            path2.addCircle(x + size * 0.21, b - size * 0.6, size * 0.28, Path.Direction.CW);
            c.save();
            c.clipPath(path2);
            paint.setColor(this.snowC);
            paint.setAlpha(Math.trunc(255 * snowW));
            c.drawCircle(x, b - size * 0.91, size * 0.36, paint);
            c.drawCircle(x - size * 0.21, b - size * 0.73, size * 0.27, paint);
            c.drawCircle(x + size * 0.21, b - size * 0.76, size * 0.28, paint);
            paint.setAlpha(255);
            c.restore();
          }
        }
      }
    }

    /** Winter mountains: bare rock below a jagged snow line, snowy peaks with a shaded side. */
    drawWinterMountain(c, i, sp) {
      const paint = this.paint, path = this.path, path2 = this.path2, col = this.col;
      const W = this.W, H = this.H, snowW = this.snowW;
      paint.setColor(mix(col[L0 + i], mix(0xFF7E8EA6, 0xFF34405F, this._night), (i === 0 ? 0.45 : 0.4) * snowW));
      c.drawPath(path, paint);
      c.save();
      c.clipPath(path);

      const step = sp / 3, line = H * (BASE[i] - AMP[i] * (i === 0 ? 0.42 : 0.25));
      const n = POINTS * 3;
      const k0 = Math.floor(this.offset[i] / step);
      path2.reset();
      path2.moveTo(-2, 0);
      for (let k = k0; k <= k0 + Math.ceil(W / step) + 2; k++) {
        const kk = ((k % n) + n) % n;
        path2.lineTo(k * step - this.offset[i], line + (hash(kk * 7 + i) - 0.5) * AMP[i] * H * 0.3);
      }
      path2.lineTo(W + 2, 0);
      path2.close();
      paint.setColor(col[L0 + i]);
      c.drawPath(path2, paint);

      // The shaded side of each peak.
      paint.setColor(this.shadowC);
      paint.setAlpha(Math.trunc(51 * snowW));
      const p0 = Math.floor(this.offset[i] / sp), p1 = Math.ceil((this.offset[i] + W) / sp) + 1;
      for (let k = p0; k < p1; k++) {
        const kk = ((k % POINTS) + POINTS) % POINTS;
        if (kk % 2 !== 0) continue;
        const ax = k * sp - this.offset[i], ay = H * (BASE[i] - AMP[i] * this.heights[i][kk]);
        const bx = ax + sp, by = H * (BASE[i] - AMP[i] * this.heights[i][(kk + 1) % POINTS]);
        path2.reset();
        path2.moveTo(ax, ay);
        path2.lineTo(bx, by);
        path2.lineTo(ax + sp * 0.25, H * BASE[i]);
        path2.close();
        c.drawPath(path2, paint);
      }
      paint.setAlpha(255);
      c.restore();
    }

    /** Snow on a hill: shading that deepens downhill, soft drifts and a shadow under the crest. */
    drawSnowyHill(c, i) {
      const paint = this.paint, path = this.path, path2 = this.path2, W = this.W, H = this.H, U = this.U;
      const a = Math.trunc(255 * this.snowW);
      if (i >= 2) {
        paint.setShader(this.snowShade[i]);
        paint.setAlpha(a);
        c.drawPath(path, paint);
        paint.setShader(null);
      }
      paint.setStyle(Paint.Style.STROKE);
      paint.setStrokeCap(Paint.Cap.ROUND);
      const step = f32(U / 40), end = f32(W + step);
      if (i >= 2) {
        // Two gentle drifts across the slope, each a soft shadow with a bright edge above.
        const period = POINTS * SPACING[i] * U;
        const waves = Math.round(period / U * 1.3) * 6.2832 / period;
        for (let q = 0; q < 2; q++) {
          const dd = H * (q === 0 ? 0.02 : 0.045) * (i === 3 ? 1.2 : 1);
          for (let pass = 0; pass < 2; pass++) {
            path2.reset();
            for (let x = -step; x <= end; x = f32(x + step)) {
              const y = this.ridge(i, x) + dd + Math.sin((x + this.offset[i]) * waves + q * 2 + i) * H * 0.007
                - (pass === 1 ? U * 0.004 : 0);
              if (x < 0) path2.moveTo(x, y);
              else path2.lineTo(x, y);
            }
            paint.setColor(pass === 1 ? 0xFFFFFFFF : this.shadowC);
            paint.setAlpha(Math.trunc(a * (pass === 1 ? 0.7 : 0.22)));
            paint.setStrokeWidth(U * (pass === 1 ? 0.003 : 0.007));
            c.drawPath(path2, paint);
          }
        }
      }
      // A soft shadow just under the crest.
      path2.reset();
      for (let x = -step; x <= end; x = f32(x + step)) {
        const y = this.ridge(i, x) + U * 0.006;
        if (x < 0) path2.moveTo(x, y);
        else path2.lineTo(x, y);
      }
      paint.setColor(this.shadowC);
      paint.setAlpha(Math.trunc(a * 0.28));
      paint.setStrokeWidth(U * 0.008);
      c.drawPath(path2, paint);
      paint.setStyle(Paint.Style.FILL);
      paint.setAlpha(255);
    }

    /** Grass blades along the ridge, swaying gently in the wind; they scroll with their hill. */
    drawGrass(c, i) {
      const paint = this.paint, path = this.path, W = this.W, U = this.U;
      if (this.snowW > 0.99) return;   // all under the snow
      const gap = U * (i === 3 ? 0.0065 : 0.009);
      const hMax = GRASS[i] * U;
      const k0 = Math.floor(this.offset[i] / gap) - 1;
      const k1 = Math.ceil((this.offset[i] + W) / gap) + 1;
      path.reset();
      for (let k = k0; k <= k1; k++) {
        const x = k * gap - this.offset[i];
        const hash = f32(Math.abs(Math.sin(k * 12.9898) * 43758.5453)) % 1;
        const h = hMax * (0.5 + 0.7 * hash);
        const y = this.ridge(i, x);
        const sway = Math.sin(this.time * 1.8 + k * 0.45) * h * 0.25 + h * 0.12;
        path.moveTo(x, y + h * 0.3);
        path.lineTo(x + sway, y - h);
      }
      paint.setStyle(Paint.Style.STROKE);
      paint.setStrokeCap(Paint.Cap.ROUND);
      paint.setStrokeWidth(Math.max(1.5, U * (i === 3 ? 0.0036 : 0.0026)));
      paint.setColor(shade(this.col[L0 + i], 1.13));
      paint.setAlpha(Math.trunc(255 * (1 - this.snowW)));
      c.drawPath(path, paint);
      paint.setAlpha(255);
      paint.setStyle(Paint.Style.FILL);
    }

    /** Haze that settles at the foot of a layer, so each layer stands out from the next. */
    drawMist(c, i) {
      const paint = this.paint, H = this.H;
      const key = this.col[MIST];
      if (this.mistShader[i] === null || this.mistKey[i] !== key) {
        this.mistKey[i] = key;
        const rgb = key & 0x00FFFFFF;
        const a = Math.trunc(255 * MIST_ALPHA[i]);
        const y0 = H * (BASE[i] - AMP[i] * 0.55), y1 = H * (BASE[i] + 0.05);
        this.mistShader[i] = new LinearGradient(0, y0, 0, y1, rgb, (a << 24) | rgb, Shader.TileMode.CLAMP);
      }
      paint.setShader(this.mistShader[i]);
      c.drawRect(0, H * (BASE[i] - AMP[i] * 0.55), this.W, H, paint);
      paint.setShader(null);
    }
  }

  /** A star of the night sky: {x, y (fractions of the screen), size, phase}. */
  function placeStar(s, rnd) {
    s[0] = rnd.nextFloat();
    s[1] = rnd.nextFloat() * 0.55;
    s[2] = 0.5 + rnd.nextFloat();
    s[3] = rnd.nextFloat() * 6.28;
  }

  /** Extra stars for a screen wider than a phone, always the same ones. */
  function moreStars(n) {
    const rnd = new JRandom(71), a = floats(n, 4);
    for (const s of a) placeStar(s, rnd);
    return a;
  }

  function hash(k) {
    const v = Math.sin(k * 12.9898 + 0.137) * 43758.5453;
    return v - Math.floor(v);
  }

  /** Lighter or darker version of a colour (f > 1 lightens). */
  function shade(c, f) {
    const r = Math.min(255, Math.trunc(((c >> 16) & 255) * f));
    const g = Math.min(255, Math.trunc(((c >> 8) & 255) * f));
    const b = Math.min(255, Math.trunc((c & 255) * f));
    return (c & 0xFF000000) | (r << 16) | (g << 8) | b;
  }

  window.ValleyScenery = ValleyScenery;
})();
