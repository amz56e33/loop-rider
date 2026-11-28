// Loop Rider on the web: holds one screen at a time, like MainActivity on Android — the menu
// (the "Made By Mirz" intro and the world picker) or one of the three worlds — and runs it every
// frame. The worlds button in a game (or Escape) returns to the picker.
(() => {
  'use strict';

  /** Device pixels per CSS pixel, capped so big phones stay smooth. */
  const MAX_DPR = 2;

  const el = document.getElementById('game');
  const ctx = el.getContext('2d', { alpha: false });
  const canvas = new Canvas(ctx);
  let screen = null, inGame = false, W = 0, H = 0, dpr = 1, last = 0, visible = true;
  let pointers = 0;

  // The first web version kept the mute setting as '1' / '0' under "muted".
  try {
    if (!Prefs.contains('muted') && localStorage.getItem('muted') === '1') Prefs.putBoolean('muted', true);
  } catch (e) { /* storage unavailable */ }

  function measure() {
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const cw = window.innerWidth, ch = window.innerHeight;
    const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
    const s = getComputedStyle(document.getElementById('safe'));
    Safe.top = (parseFloat(s.paddingTop) || 0) * dpr;
    Safe.right = (parseFloat(s.paddingRight) || 0) * dpr;
    Safe.bottom = (parseFloat(s.paddingBottom) || 0) * dpr;
    Safe.left = (parseFloat(s.paddingLeft) || 0) * dpr;
    el.style.width = cw + 'px';
    el.style.height = ch + 'px';
    if (w === W && h === H) return;
    W = w; H = h;
    el.width = W; el.height = H;
    if (screen) screen.resize(W, H);
  }

  // ---------------------------------------------------------------- screens

  /** The world picker; with the intro first when the app opens. */
  function showMenu(intro) {
    inGame = false;
    const lastWorld = Prefs.getInt('world', 0);
    swap(new MenuView(intro, lastWorld, Prefs.getBoolean('muted', false), startWorld));
  }

  function startWorld(world) {
    Prefs.putInt('world', world);
    inGame = true;
    if (world === Worlds.CLASSIC) swap(new ClassicView(backToMenu));
    else swap(new GameView(world, backToMenu));
    keepAwake();
  }

  function backToMenu() {
    if (inGame) showMenu(false);
  }

  function swap(next) {
    if (screen) {
      screen.pause();
      screen.release();
    }
    screen = next;
    pointers = 0;
    if (W) screen.resize(W, H);
    if (visible) screen.resume();
  }

  // ---------------------------------------------------------------- the frame loop

  function frame(t) {
    requestAnimationFrame(frame);
    const dt = last ? Math.max(0, (t - last) / 1000) : 1 / 60;
    last = t;
    if (!screen || !W || !visible) return;
    // A fresh canvas state every frame, like Android's lockCanvas.
    while (canvas.stack.length) canvas.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    screen.frame(dt, canvas);
  }

  // ---------------------------------------------------------------- touch

  // Like Android: only the first finger down is a tap (ACTION_DOWN), and "up" when the last one lifts.
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    Sfx.unlock();
    pointers++;
    if (pointers === 1 && screen) screen.touch('down', e.clientX * dpr, e.clientY * dpr);
  });
  const lift = (type) => (e) => {
    if (pointers === 0) return;
    pointers = Math.max(0, pointers - 1);
    if (pointers === 0 && screen) screen.touch(type, e.clientX * dpr, e.clientY * dpr);
  };
  el.addEventListener('pointerup', lift('up'));
  el.addEventListener('pointercancel', lift('cancel'));
  // Keep the page from scrolling, zooming or showing the copy menu, and wake the sound on old iPhones.
  el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  el.addEventListener('touchend', () => Sfx.unlock());
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  // On a computer: Space or Up hops, Escape goes back to the worlds.
  window.addEventListener('keydown', (e) => {
    if (e.repeat || !screen) return;
    if (e.code === 'Escape') { backToMenu(); return; }
    if (inGame && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'Enter')) {
      e.preventDefault();
      Sfx.unlock();
      screen.touch('down', W / 2, H * 0.62);
      screen.touch('up', W / 2, H * 0.62);
    }
  });

  // ---------------------------------------------------------------- lifecycle

  document.addEventListener('visibilitychange', () => {
    const v = document.visibilityState === 'visible';
    if (v === visible) return;
    visible = v;
    last = 0;
    if (!screen) return;
    if (v) { screen.resume(); keepAwake(); }
    else screen.pause();
  });

  /** Keeps the screen on while playing, like the Android app. */
  let wakeLock = null;
  async function keepAwake() {
    try {
      if (!navigator.wakeLock || (wakeLock && !wakeLock.released)) return;
      wakeLock = await navigator.wakeLock.request('screen');
    } catch (e) { /* not allowed or not supported */ }
  }

  window.addEventListener('resize', measure);
  window.addEventListener('orientationchange', () => setTimeout(measure, 300));

  /** For checking things from the browser console. */
  window.loopRider = { get screen() { return screen; } };

  Sfx.init();
  measure();
  showMenu(true);
  requestAnimationFrame(frame);

  // Works offline once opened (and can be added to the home screen).
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
  }
})();
