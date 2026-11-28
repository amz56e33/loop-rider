// The Space song mixer, running on the audio thread (a port of SongPlayer.java's mixer).
//
// The song plays only while the player keeps tapping: each tap keeps it going for HOLD seconds;
// when the taps stop it slows down and stops like a tape; the next tap carries on from the same
// place, skipping ahead to start right on a clear note if one is coming within SNAP seconds.
// Every tap also plays the jump sound ("Deep space hop") at full volume, mixed in here with the
// song and through the same soft limiter.
'use strict';

const HOLD = 0.6, SNAP = 0.45, TAPE_STOP = 0.8, TAPE_MIN_SPEED = 0.06, TAPE_HOLD = 0.4, TAPE_FADE = 0.45;
const VOLUME = 0.6;
const STOPPED = 0, PLAYING = 1, SLOWING = 2;
const VOICES = 6;                                 // overlapping jump sounds (their echoes)

function limit(v) {
  const knee = 0.8, room = 1 - knee, a = Math.abs(v);
  if (a <= knee) return v;
  const y = knee + room * Math.tanh((a - knee) / room);
  return v < 0 ? -y : y;
}

class SongMixer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.L = null; this.R = null; this.len = 0; this.notes = [];
    this.state = STOPPED; this.pos = 0; this.speed = 1; this.gain = 0;
    this.gainStep = 0; this.speedStep = 0; this.slowFrom = 1; this.gainFrom = 0;
    this.keepUntil = 0; this.slowStart = 0; this.clock = 0;
    this.nextNote = 0; this.rewindPending = false; this.muted = false;
    this.jL = null; this.jR = null;
    this.voicePos = new Float64Array(VOICES); this.voiceOn = new Uint8Array(VOICES); this.voiceStart = new Float64Array(VOICES);
    this.queue = [];
    this.port.onmessage = (e) => this.queue.push(e.data);
  }

  handle(m) {
    const ready = this.L !== null;
    if (m.t === 'song') {
      this.L = m.l; this.R = m.r; this.len = m.l.length; this.notes = m.notes;
      this.pos = 0; this.nextNote = 0; this.state = STOPPED; this.gain = 0;
    } else if (m.t === 'jump') {
      this.jL = m.l; this.jR = m.r;
    } else if (m.t === 'reset') {
      this.state = STOPPED; this.gain = 0; this.voiceOn.fill(0);
    } else if (m.t === 'mute') {
      this.muted = m.v;
      if (m.v) { this.state = STOPPED; this.gain = 0; this.voiceOn.fill(0); }
    } else if (m.t === 'stop') {
      if (ready && this.state === PLAYING) this.beginSlowing();
    } else if (m.t === 'rewind') {
      if (this.state === STOPPED) { this.pos = 0; this.nextNote = 0; }
      else this.rewindPending = true;
    } else if (m.t === 'tap') {
      if (this.muted) return;
      this.startJump();                         // the jump sound plays on every tap, right away
      if (!ready) return;
      this.keepUntil = this.clock + HOLD * sampleRate;
      if (this.rewindPending) {                 // new game: start the song over
        this.rewindPending = false;
        this.state = STOPPED;
        this.startFrom(0, false);
        return;
      }
      if (this.state === PLAYING) return;
      if (this.state === SLOWING) {             // still sounding: bring it straight back
        this.state = PLAYING;
        this.gainStep = Math.max(1e-6, (1 - this.gain) / (0.06 * sampleRate));
        this.speedStep = Math.max(1e-6, (1 - this.speed) / (0.12 * sampleRate));
        return;
      }
      // Stopped: carry on from the same place, right on the next note if one is close.
      const rate = sampleRate, snap = SNAP * rate, from = this.pos, ns = this.notes;
      let to = from, snapped = false;
      for (const n of ns) {
        if (n < from - 0.02 * rate) continue;
        if (n - from <= snap) { to = Math.max(0, n - 0.006 * rate); snapped = true; }
        break;
      }
      if (!snapped && from > this.len - snap && ns.length > 0 && ns[0] + this.len - from <= snap) {
        to = Math.max(0, ns[0] - 0.006 * rate);
        snapped = true;
      }
      this.startFrom(to, snapped);
    }
  }

  /** Starts a jump sound; with all voices busy, the oldest (by now only a faint echo) gives way. */
  startJump() {
    if (this.jL === null) return;
    let v = 0;
    for (let k = 0; k < VOICES; k++) {
      if (!this.voiceOn[k]) { v = k; break; }
      if (this.voiceStart[k] < this.voiceStart[v]) v = k;
    }
    this.voicePos[v] = 0;
    this.voiceStart[v] = this.clock;
    this.voiceOn[v] = 1;
  }

  startFrom(at, snapped) {
    this.pos = at;
    const ns = this.notes;
    this.nextNote = 0;
    while (this.nextNote < ns.length && ns[this.nextNote] <= this.pos) this.nextNote++;
    this.state = PLAYING;
    this.speed = 1;
    this.gain = 0;
    this.gainStep = 1 / ((snapped ? 0.012 : 0.05) * sampleRate);
  }

  beginSlowing() {
    this.state = SLOWING;
    this.slowStart = this.clock;
    this.slowFrom = this.speed;
    this.gainFrom = this.gain;
  }

  process(inputs, outputs) {
    while (this.queue.length) this.handle(this.queue.shift());
    const out = outputs[0], oL = out[0], oR = out[1] || out[0], n = oL.length;
    const L = this.L, R = this.R, len = this.len, ns = this.notes;
    let hits = 0;
    for (let i = 0; i < n; i++) {
      let l = 0, r = 0;
      if (L !== null && this.state !== STOPPED) {
        if (this.state === PLAYING) {
          if (this.clock >= this.keepUntil) this.beginSlowing();
          else {
            if (this.gain < 1) this.gain = Math.min(1, this.gain + this.gainStep);
            if (this.speed < 1) this.speed = Math.min(1, this.speed + this.speedStep);
          }
        }
        if (this.state === SLOWING) {
          const tt = (this.clock - this.slowStart) / sampleRate;
          this.speed = this.slowFrom + (TAPE_MIN_SPEED - this.slowFrom) * Math.min(1, tt / TAPE_STOP);
          this.gain = tt < TAPE_HOLD ? this.gainFrom : Math.max(0, this.gainFrom * (1 - (tt - TAPE_HOLD) / TAPE_FADE));
          if (tt >= TAPE_HOLD + TAPE_FADE) {
            this.state = STOPPED;
            this.gain = 0;
            if (this.rewindPending) { this.rewindPending = false; this.pos = 0; this.nextNote = 0; }
          }
        }
        if (this.state !== STOPPED) {
          // 4-point Hermite interpolation: smooth at any speed.
          const i1 = this.pos | 0, f = this.pos - i1;
          const i0 = i1 === 0 ? len - 1 : i1 - 1;
          const i2 = i1 + 1 >= len ? 0 : i1 + 1, i3 = i2 + 1 >= len ? 0 : i2 + 1;
          const g = this.gain * VOLUME;
          for (let c = 0; c < 2; c++) {
            const d = c === 0 ? L : R;
            const y0 = d[i0], y1 = d[i1], y2 = d[i2], y3 = d[i3];
            const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
            const v = (((c3 * f + c2) * f + c1) * f + y1) * g;
            if (c === 0) l = v; else r = v;
          }
          this.pos += this.speed;
          if (this.pos >= len) { this.pos -= len; this.nextNote = 0; }
          while (this.nextNote < ns.length && this.pos >= ns[this.nextNote]) {
            if (this.state === PLAYING) hits++;
            this.nextNote++;
          }
        }
      }
      const jL = this.jL;
      if (jL !== null) {
        const jR = this.jR, jn = jL.length;
        for (let v = 0; v < VOICES; v++) {
          if (!this.voiceOn[v]) continue;
          const k = this.voicePos[v];
          if (k >= jn) { this.voiceOn[v] = 0; continue; }
          l += jL[k];
          r += jR[k];
          this.voicePos[v] = k + 1;
        }
      }
      oL[i] = limit(l);
      if (oR !== oL) oR[i] = limit(r);
      this.clock++;
    }
    if (hits) this.port.postMessage(hits);
    return true;
  }
}

registerProcessor('song-mixer', SongMixer);
