'use strict';
/*
 * Loop Rider sound effects, synthesised with the Web Audio API.
 * Same recipes as tools/make_sounds.py (Android), so both versions sound the same.
 */
const Sounds = (() => {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = AC ? new AC() : null;
  let muted = false;
  try { muted = localStorage.getItem('muted') === '1'; } catch (e) { /* storage unavailable */ }

  // Pitch steps for the score chime: major pentatonic from C5 to C7.
  const SCALE = [0.5, 0.5612, 0.63, 0.7492, 0.8409, 1.0, 1.1225, 1.2599, 1.4983, 1.6818, 2.0];

  function makeBuffer(seconds, fn) {
    const rate = ctx.sampleRate;
    const n = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(1, n, rate);
    const d = buf.getChannelData(0);
    let peak = 1e-9;
    const state = {};
    for (let i = 0; i < n; i++) {
      d[i] = fn(i / rate, state, rate);
      peak = Math.max(peak, Math.abs(d[i]));
    }
    for (let i = 0; i < n; i++) d[i] *= 0.9 / peak;
    return buf;
  }

  const env = (t, attack, decay) => (attack > 0 ? Math.min(1, t / attack) : 1) * Math.exp(-t / decay);

  let buffers = null;
  function build() {
    if (!ctx || buffers) return;
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    buffers = {
      // Soft rounded "bloop": sine sweeping up 430 -> 720 Hz.
      hop: makeBuffer(0.11, (t, s, rate) => {
        const f = 430 + 290 * (1 - Math.exp(-t / 0.025));
        s.p = (s.p || 0) + 2 * Math.PI * f / rate;
        return (Math.sin(s.p) + 0.15 * Math.sin(2 * s.p)) * env(t, 0.004, 0.035);
      }),
      // Gentle bell at C6 with soft partials.
      score: makeBuffer(0.45, (t) => {
        const f = 1046.5;
        return (Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.16)
          + 0.35 * Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t / 0.07)
          + 0.12 * Math.sin(2 * Math.PI * f * 3.01 * t) * Math.exp(-t / 0.04)) * Math.min(1, t / 0.002);
      }),
      // Low thud sweeping down plus a short low-passed noise crumble.
      crash: makeBuffer(0.5, (t, s, rate) => {
        const f = 55 + 140 * Math.exp(-t / 0.06);
        s.p = (s.p || 0) + 2 * Math.PI * f / rate;
        s.lp = (s.lp || 0) + 0.12 * ((rand() * 2 - 1) - (s.lp || 0));
        return Math.sin(s.p) * env(t, 0.002, 0.14) + s.lp * 2.2 * env(t, 0.001, 0.07);
      }),
      // Rising three-note chime: C6, E6, G6.
      best: makeBuffer(0.85, (t) => {
        let v = 0;
        for (const [f, start] of [[1046.5, 0], [1318.5, 0.09], [1568.0, 0.18]]) {
          const u = t - start;
          if (u < 0) continue;
          v += (Math.sin(2 * Math.PI * f * u) * Math.exp(-u / 0.22)
            + 0.3 * Math.sin(2 * Math.PI * f * 2 * u) * Math.exp(-u / 0.08)) * Math.min(1, u / 0.003);
        }
        return v;
      }),
    };
  }

  function play(name, volume, rate = 1) {
    if (!ctx || muted) return;
    build();
    if (ctx.state === 'suspended') ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(ctx.destination);
    src.start();
  }

  return {
    unlock() { if (ctx && ctx.state === 'suspended') ctx.resume(); build(); },
    isMuted: () => muted,
    setMuted(m) {
      muted = m;
      try { localStorage.setItem('muted', m ? '1' : '0'); } catch (e) { /* ignore */ }
    },
    hop: () => play('hop', 0.45),
    score(n) {
      const len = SCALE.length, period = 2 * (len - 1);
      let i = (n - 1) % period;
      if (i >= len) i = period - i;
      play('score', 0.4, SCALE[i]);
    },
    crash: () => play('crash', 0.9),
    best: () => play('best', 0.6),
  };
})();
