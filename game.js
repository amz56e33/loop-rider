'use strict';
/*
 * Loop Rider (desktop): tap/click/Space to make the hoop hop, keep the wire threaded through it.
 * Port of the Android GameView. All game state is in "units": 1 unit = U pixels, where
 * U = min(screen width, 0.7 * screen height). That keeps the game identical on phones,
 * laptops, ultrawide monitors and 4K screens; wider screens simply show more of the wire.
 */
(() => {
  const BACKGROUND = '#E6EBE0';
  const HOOP = '#ED6A5A';
  const HOOP_WALL = '#C9513F';
  const INK = '#2B2D42';
  const INK_SOFT = '#8D93AB';
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  const READY = 0, PLAYING = 1, DEAD = 2, INTRO = 3;
  const INTRO_TIME = 4.2;

  // Game tuning, matching the Android version (portrait phone: width 1, height 2.22 units).
  const RX = 0.145, RY = 0.218, THICK = 0.051;  // hoop outer half-size and rim thickness
  const GRAVITY = 3.111, JUMP_V = -0.6222;      // units/s^2, units/s
  const SEG = 0.2, WIRE_W = 0.026;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const HAS_LETTER_SPACING = 'letterSpacing' in ctx;

  let W = 0, H = 0, U = 1, dpr = 1;   // CSS pixels and scale
  let w = 1, h = 1;                   // screen size in units
  let safeTop = 0, safeRight = 0;     // notch / Dynamic Island insets, in units

  let state = INTRO, time = 0, stateTime = 0;
  let hoopX = 0.32, hoopY = 0.5, hoopVy = 0;
  let camX = 0, speed = 0.42, flatLeft = 7;
  let score = 0, best = 0, newBest = false, bestChimed = false, introChimed = false;
  let shake = 0, flash = 0, scorePop = 0;
  let wire = [];     // {x, y, scored}
  let shards = [];   // {x, y, vx, vy, life, angle, spin, size}
  let hearts = [];   // {x, y, speed, size, phase}
  let pendingTap = null;

  try { best = parseInt(localStorage.getItem('best') || '0', 10) || 0; } catch (e) { /* ignore */ }

  // ------------------------------------------------------------------ setup

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    U = Math.min(W, H * 0.7);
    w = W / U;
    h = H / U;
    hoopX = 0.32 * Math.min(w, 2.2);
    const safe = document.getElementById('safe');
    if (safe) {
      const r = safe.getBoundingClientRect();
      safeTop = r.top / U;
      safeRight = (W - r.right) / U;
    }
    if (state !== PLAYING) {
      // Re-lay the wire for the new screen size (only when not mid-run).
      if (state === READY || state === DEAD) reset();
      else layWire();
    }
  }

  function layWire() {
    camX = 0;
    flatLeft = 7;
    wire = [{ x: -SEG * 2, y: h * 0.5, scored: true }, { x: -SEG, y: h * 0.5, scored: true }];
    extendWire();
  }

  function reset() {
    state = READY;
    stateTime = 0;
    score = 0;
    newBest = false;
    bestChimed = false;
    hoopY = h * 0.5;
    hoopVy = 0;
    speed = 0.42;
    shards = [];
    shake = 0;
    scorePop = 0;
    layWire();
  }

  function startIntro() {
    state = INTRO;
    stateTime = 0;
    hearts = [];
    for (let i = 0; i < 18; i++) {
      hearts.push({
        x: Math.random() * w, y: Math.random() * h,
        speed: 0.07 + Math.random() * 0.11, size: 0.015 + Math.random() * 0.025,
        phase: Math.random() * 6.28,
      });
    }
  }

  function setState(s) { state = s; stateTime = 0; }

  // ------------------------------------------------------------------ wire

  function extendWire() {
    while (wire[wire.length - 1].x < camX + w + SEG * 3) {
      const last = wire[wire.length - 1];
      let y;
      if (flatLeft > 0) {
        flatLeft--;
        y = h * 0.5;
      } else {
        const d = Math.min(score, 60) / 60;
        const amp = 0.1 + 0.1556 * d;
        y = last.y + (Math.random() * 2 - 1) * amp;
        y = Math.max(h * 0.22, Math.min(h * 0.78, y));
      }
      const x = last.x + SEG;
      wire.push({ x, y, scored: x <= hoopX });
    }
    while (wire.length > 4 && wire[2].x < camX - SEG) wire.shift();
  }

  /** Wire height at world x: Catmull-Rom curve through the control points. */
  function wireY(wx) {
    const n = wire.length;
    for (let i = 0; i < n - 1; i++) {
      const p1 = wire[i], p2 = wire[i + 1];
      if (wx >= p1.x && wx <= p2.x) {
        const y0 = wire[Math.max(0, i - 1)].y, y3 = wire[Math.min(n - 1, i + 2)].y;
        const y1 = p1.y, y2 = p2.y;
        const t = (wx - p1.x) / (p2.x - p1.x), t2 = t * t, t3 = t2 * t;
        return 0.5 * ((2 * y1) + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2
          + (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
      }
    }
    return wire[n - 1].y;
  }

  // ------------------------------------------------------------------ input

  function tap(clientX, clientY) {
    Sounds.unlock();
    pendingTap = { x: clientX / U, y: clientY / U };
  }

  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(e.clientX, e.clientY); });
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'Enter' || e.code === 'KeyW') {
      e.preventDefault();
      tap(-1000, -1000); // off-screen: never hits the mute button
    } else if (e.code === 'KeyM') {
      toggleMute();
    } else if (e.code === 'KeyF' && !window.loopRiderDesktop) {
      // Browser fallback for full screen (the desktop app handles F11 / Esc itself).
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
    }
  });
  window.addEventListener('resize', resize);

  function toggleMute() {
    Sounds.setMuted(!Sounds.isMuted());
    if (!Sounds.isMuted()) Sounds.hop();
  }

  // ------------------------------------------------------------------ update

  function update(dt) {
    time += dt;
    stateTime += dt;
    let t = pendingTap;
    pendingTap = null;
    if (t && (state === READY || state === DEAD) && onMuteButton(t.x, t.y)) {
      toggleMute();
      t = null;
    }

    switch (state) {
      case INTRO:
        if (!introChimed && stateTime > 0.5) { introChimed = true; Sounds.best(); }
        for (const ht of hearts) {
          ht.y -= ht.speed * dt;
          if (ht.y < -ht.size * 2) { ht.y = h + ht.size * 2; ht.x = Math.random() * w; }
        }
        if (stateTime > INTRO_TIME || (t && stateTime > 0.6)) reset();
        break;

      case READY:
        hoopY = h * 0.5 + Math.sin(time * 2.6) * RY * 0.18;
        if (t) { setState(PLAYING); hoopVy = JUMP_V; Sounds.hop(); }
        break;

      case PLAYING:
        if (t) { hoopVy = JUMP_V; Sounds.hop(); }
        hoopVy += GRAVITY * dt;
        hoopY += hoopVy * dt;
        speed = 0.42 + 0.012 * Math.min(score, 40);
        camX += speed * dt;
        extendWire();
        for (const p of wire) {
          if (!p.scored && p.x - camX <= hoopX) {
            p.scored = true;
            score++;
            scorePop = 1;
            Sounds.score(score);
          }
        }
        if (hitsWire() || hoopY - RY < 0 || hoopY + RY > h) die();
        break;

      case DEAD:
        if (newBest && !bestChimed && stateTime > 0.45) { bestChimed = true; Sounds.best(); }
        if (t && stateTime > 0.7) reset();
        break;
    }

    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      s.vy += GRAVITY * 0.6 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.spin * dt;
      s.life -= dt;
      if (s.life <= 0) shards.splice(i, 1);
    }
    shake = Math.max(0, shake - 0.1 * dt);
    flash = Math.max(0, flash - dt * 3);
    scorePop = Math.max(0, scorePop - dt * 5);
    canvas.style.cursor = state === PLAYING ? 'none' : 'default';
  }

  /** The wire must pass through the hoop's opening without touching the rim. */
  function hitsWire() {
    const irx = RX - THICK, iry = RY - THICK, margin = WIRE_W * 0.5;
    for (const o of [-0.5, 0, 0.5]) {
      const half = iry * Math.sqrt(1 - o * o) - margin;
      if (Math.abs(wireY(camX + hoopX + o * irx) - hoopY) > half) return true;
    }
    return false;
  }

  function die() {
    setState(DEAD);
    shake = 0.035;
    flash = 1;
    Sounds.crash();
    if (navigator.vibrate) navigator.vibrate(60);
    // iPhone app: ask the native side for a haptic bump.
    const native = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.haptic;
    if (native) native.postMessage('crash');
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 0.25 + Math.random() * 0.55;
      shards.push({
        x: hoopX + Math.cos(a) * (RX - THICK * 0.5), y: hoopY + Math.sin(a) * (RY - THICK * 0.5),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.35,
        life: 0.9 + Math.random() * 0.5, angle: Math.random() * 360, spin: (Math.random() * 2 - 1) * 540,
        size: THICK * (0.5 + Math.random() * 0.7),
      });
    }
    if (score > best) {
      best = score;
      newBest = true;
      try { localStorage.setItem('best', String(best)); } catch (e) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ drawing

  function render() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, W, H);

    if (state === INTRO) { renderIntro(); return; }

    // World drawing in units.
    ctx.save();
    ctx.scale(U, U);
    if (shake > 0) ctx.translate((Math.random() * 2 - 1) * shake, (Math.random() * 2 - 1) * shake);

    const showHoop = state !== DEAD;
    if (showHoop) drawHoopHalf(true);   // back (left) half, behind the wire

    ctx.beginPath();
    const step = 1 / 72;
    for (let sx = -step; sx <= w + step; sx += step) {
      const y = wireY(camX + sx);
      if (sx < 0) ctx.moveTo(sx, y); else ctx.lineTo(sx, y);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = WIRE_W;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    if (showHoop) drawHoopHalf(false);  // front (right) half, over the wire

    ctx.fillStyle = HOOP;
    for (const s of shards) {
      ctx.globalAlpha = Math.min(1, s.life / 0.5);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle * Math.PI / 180);
      const hs = s.size * 0.5;
      roundRect(-hs, -hs * 0.6, hs * 2, hs * 1.2, hs * 0.3);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    if (flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.78 * flash})`;
      ctx.fillRect(0, 0, W, H);
    }
    drawHud();
  }

  function ellipse(cx, cy, rx, ry) {
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  }

  /**
   * Thick hoop seen slightly from the side. O = outer ellipse, H = opening (centred),
   * L = opening-sized ellipse shifted left. Light face = O - L - H, dark face = (L and O) - H.
   */
  function drawHoopHalf(back) {
    const cx = hoopX, cy = hoopY, irx = RX - THICK, iry = RY - THICK;
    const big = 100;
    ctx.save();
    ctx.beginPath();
    if (back) ctx.rect(-big, -big, cx + big, big * 2); else ctx.rect(cx, -big, big * 2, big * 2);
    ctx.clip();

    const outsideOf = (fn) => {           // clip to everything outside a shape
      ctx.beginPath();
      ctx.rect(-big, -big, big * 2, big * 2);
      fn();
      ctx.clip('evenodd');
    };
    const L = () => ctx.ellipse(cx - THICK * 1.075, cy, irx + THICK * 0.075, iry * 1.04, 0, 0, Math.PI * 2);
    const Hh = () => ellipse(cx, cy, irx, iry);
    const O = () => ellipse(cx, cy, RX, RY);

    // Light outer face
    ctx.save();
    outsideOf(L);
    outsideOf(Hh);
    ctx.beginPath(); O();
    ctx.fillStyle = HOOP;
    ctx.fill();
    ctx.restore();

    // Dark inside wall
    ctx.save();
    ctx.beginPath(); O(); ctx.clip();
    outsideOf(Hh);
    ctx.beginPath(); L();
    ctx.fillStyle = HOOP_WALL;
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  function roundRect(x, y, ww, hh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + ww, y, x + ww, y + hh, r);
    ctx.arcTo(x + ww, y + hh, x, y + hh, r);
    ctx.arcTo(x, y + hh, x, y, r);
    ctx.arcTo(x, y, x + ww, y, r);
    ctx.closePath();
  }

  /** Text in screen pixels; size in units, x/y in units. spacing is in em. */
  function text(s, x, y, size, color, alpha, weight, spacing = 0, rtl = false) {
    const px = size * U;
    ctx.font = `${weight} ${px}px ${FONT}`;
    ctx.letterSpacing = spacing ? `${spacing * px}px` : '0px';
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    if (spacing && !HAS_LETTER_SPACING) {
      // Older WebKit (iPhone) ignores ctx.letterSpacing: place letters one by one instead.
      const gap = spacing * px;
      const widths = [...s].map((ch) => ctx.measureText(ch).width);
      const total = widths.reduce((sum, cw) => sum + cw, 0) + gap * (widths.length - 1);
      let cx = x * U - total / 2;
      ctx.textAlign = 'left';
      [...s].forEach((ch, i) => { ctx.fillText(ch, cx, y * U); cx += widths[i] + gap; });
    } else {
      // Letter spacing adds space after the last letter too; shift to stay centred.
      ctx.fillText(s, x * U + (spacing ? spacing * px / 2 : 0), y * U);
    }
    ctx.globalAlpha = 1;
  }

  function drawHud() {
    const a = Math.min(1, stateTime / 0.35);
    const cx = w / 2;
    if (state === PLAYING) {
      text(String(score), cx, h * 0.17, 0.2 * (1 + 0.18 * scorePop), INK, 1, 300);
    } else if (state === READY) {
      text('LOOP RIDER', cx, h * 0.17, 0.105, INK, a, 500, 0.12);
      const pulse = 0.55 + 0.45 * Math.sin(time * 4);
      text(isTouch ? 'TAP TO HOP' : 'CLICK OR PRESS SPACE TO HOP', cx, h * 0.235, isTouch ? 0.05 : 0.04,
        INK_SOFT, a * pulse, 500, 0.3);
      text('BEST', cx, h * 0.79, 0.04, INK_SOFT, a, 500, 0.3);
      text(String(best), cx, h * 0.865, 0.14, INK, a, 300);
    } else if (state === DEAD) {
      text('SCORE', cx, h * 0.14, 0.04, INK_SOFT, a, 500, 0.3);
      text(String(score), cx, h * 0.255, 0.26, INK, a, 300);
      if (newBest) text('NEW BEST!', cx, h * 0.315, 0.05, HOOP, a, 500, 0.2);
      else text('BEST  ' + best, cx, h * 0.315, 0.045, INK_SOFT, a, 500, 0.2);
      if (stateTime > 0.7) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 4);
        text(isTouch ? 'TAP TO RETRY' : 'CLICK OR PRESS SPACE TO RETRY', cx, h * 0.8, isTouch ? 0.05 : 0.04,
          INK, pulse, 500, 0.3);
      }
    }
    if (state === READY || state === DEAD) drawMuteButton(a);
  }

  const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  // Mute button in the top-right corner of the menu screens.
  const muteCx = () => w - 0.1 - safeRight;
  const muteCy = () => 0.1 + safeTop;
  function onMuteButton(x, y) {
    const dx = x - muteCx(), dy = y - muteCy();
    return dx * dx + dy * dy <= 0.09 * 0.09;
  }

  function drawMuteButton(alpha) {
    const cx = muteCx(), cy = muteCy(), u = 0.012;
    ctx.save();
    ctx.scale(U, U);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = INK_SOFT;
    ctx.strokeStyle = INK_SOFT;
    ctx.beginPath();
    ctx.moveTo(cx - 3.2 * u, cy - 1.3 * u);
    ctx.lineTo(cx - 1.6 * u, cy - 1.3 * u);
    ctx.lineTo(cx + 0.6 * u, cy - 3.3 * u);
    ctx.lineTo(cx + 0.6 * u, cy + 3.3 * u);
    ctx.lineTo(cx - 1.6 * u, cy + 1.3 * u);
    ctx.lineTo(cx - 3.2 * u, cy + 1.3 * u);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = u * 0.55;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (Sounds.isMuted()) {
      ctx.moveTo(cx + 1.9 * u, cy - 1.3 * u); ctx.lineTo(cx + 4.5 * u, cy + 1.3 * u);
      ctx.moveTo(cx + 1.9 * u, cy + 1.3 * u); ctx.lineTo(cx + 4.5 * u, cy - 1.3 * u);
    } else {
      ctx.ellipse(cx + 1.4 * u, cy, 2.2 * u, 2.2 * u, 0, -Math.PI / 4, Math.PI / 4);
      ctx.moveTo(cx + 1.9 * u + 3.3 * u * Math.cos(-Math.PI / 4), cy + 3.6 * u * Math.sin(-Math.PI / 4));
      ctx.ellipse(cx + 1.9 * u, cy, 3.3 * u, 3.6 * u, 0, -Math.PI / 4, Math.PI / 4);
    }
    ctx.stroke();
    ctx.restore();
  }

  function heart(cx, cy, s) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.9);
    ctx.bezierCurveTo(cx - s * 1.5, cy - s * 0.1, cx - s * 0.9, cy - s * 1.3, cx, cy - s * 0.55);
    ctx.bezierCurveTo(cx + s * 0.9, cy - s * 1.3, cx + s * 1.5, cy - s * 0.1, cx, cy + s * 0.9);
    ctx.closePath();
    ctx.fill();
  }

  /** Welcome screen: a beating heart and the dedication in Persian. */
  function renderIntro() {
    const fadeIn = Math.min(1, stateTime / 0.8);
    const fadeOut = Math.min(1, Math.max(0, (INTRO_TIME - stateTime) / 0.6));
    const fade = fadeIn * fadeOut;
    const cx = w / 2;

    ctx.save();
    ctx.scale(U, U);
    ctx.fillStyle = HOOP;
    for (const ht of hearts) {
      const x = ht.x + Math.sin(time * 1.5 + ht.phase) * 0.02;
      // Fade out behind the big heart and the text so they stay clean.
      let clear = 1;
      if (Math.abs(x - cx) < 0.4) clear = Math.min(1, Math.max(0, (Math.abs(ht.y - h * 0.51) - h * 0.2) / (h * 0.05)));
      ctx.globalAlpha = 0.22 * fade * clear;
      heart(x, ht.y, ht.size);
    }
    const beat = Math.pow(Math.max(0, Math.sin(time * 3.2)), 8);
    const rise = (1 - fadeIn) * h * 0.03;
    ctx.globalAlpha = fade;
    heart(cx, h * 0.36 + rise, 0.1 * (1 + 0.08 * beat));
    ctx.fillStyle = INK_SOFT;
    ctx.globalAlpha = 0.47 * fade;
    ctx.fillRect(cx - 0.06, h * 0.69 + rise, 0.12, 0.004);
    ctx.restore();

    text('این بازی برای', cx, h * 0.5 + rise, 0.07, INK, fade, 400, 0, true);
    text('مامان فروغ', cx, h * 0.585 + rise, 0.13, HOOP, fade, 700, 0, true);
    text('ساخته شده', cx, h * 0.65 + rise, 0.07, INK, fade, 400, 0, true);
  }

  // ------------------------------------------------------------------ main loop

  resize();
  startIntro();
  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Web version only: cache the game for offline play (not used by the Mac/Windows/iPhone apps).
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode is optional */ });
  }
})();
