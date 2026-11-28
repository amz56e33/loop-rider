// Loop Rider's sounds on the web, with the Web Audio API: the same sound files as the Android app,
// at the same volumes and pitches (ClassicSounds, PianoSounds, SpaceSounds and SongPlayer).
'use strict';

const Sfx = {
  ctx: null,
  buffers: {},
  songNode: null,
  songHits: 0,

  /** Creates the audio context and starts loading every sound in the background. */
  init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || this.ctx) return;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { this.ctx = new AC(); }
    const names = ['sfx_hop', 'sfx_score', 'sfx_crash', 'sfx_best', 'sfx_magic', 'sfx_jump',
      'piano_48', 'piano_54', 'piano_60', 'piano_66', 'piano_72', 'piano_78'];
    for (const n of names) this.load(n, `sounds/${n}.wav`);
    this.loadSong();
  },

  /** Browsers only allow sound after the player touches the screen: call on every touch. */
  unlock() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state !== 'running') {
      try { ctx.resume(); } catch (e) { /* ignore */ }
      // An iPhone needs a sound started inside the touch itself to wake up.
      try {
        const b = ctx.createBuffer(1, 1, ctx.sampleRate), s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
      } catch (e) { /* ignore */ }
    }
  },

  async fetchDecode(url) {
    const res = await fetch(url);
    const data = await res.arrayBuffer();
    return new Promise((ok, fail) => {
      const p = this.ctx.decodeAudioData(data, ok, fail);
      if (p && p.then) p.then(ok, fail);
    });
  },

  async load(name, url) {
    try { this.buffers[name] = await this.fetchDecode(url); } catch (e) { console.warn('sound', name, e); }
  },

  /** Plays a loaded sound at a volume and playback rate, like SoundPool.play. */
  play(name, volume, rate = 1) {
    const ctx = this.ctx, buf = this.buffers[name];
    if (!ctx || !buf || ctx.state !== 'running') return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(ctx.destination);
    src.start();
    return { src, g };
  },

  /** The Space song and the jump sound go to the mixer on the audio thread, once. */
  async loadSong() {
    const ctx = this.ctx;
    try {
      if (!ctx.audioWorklet) return;
      await ctx.audioWorklet.addModule('song-worklet.js');
      const node = new AudioWorkletNode(ctx, 'song-mixer', { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(ctx.destination);
      node.port.onmessage = (e) => { this.songHits += e.data; };
      this.songNode = node;
      const jump = await this.fetchDecode('sounds/sfx_jump.wav');
      node.port.postMessage({ t: 'jump', l: jump.getChannelData(0), r: jump.getChannelData(jump.numberOfChannels > 1 ? 1 : 0) });
      const song = await this.fetchDecode('sounds/space_song.mp3');
      const l = song.getChannelData(0), r = song.getChannelData(song.numberOfChannels > 1 ? 1 : 0);
      const notes = refineNotes(l, r, l.length, ctx.sampleRate);
      node.port.postMessage({ t: 'song', l, r, notes });
    } catch (e) {
      console.warn('song', e);
    }
  },

  song(msg) { if (this.songNode) this.songNode.port.postMessage(msg); },
};

/** Where the song strikes a clear, crisp note (seconds); see SongPlayer.java. */
const SONG_NOTES = [
  2.4613, 4.5250, 4.7166, 4.8994, 5.2767, 5.4625, 5.6512, 5.8398, 6.0285, 7.1517, 7.3375, 7.5233,
  7.7148, 7.9006, 8.0863, 8.2750, 8.4608, 8.8439, 9.0268, 10.3068, 10.7160, 10.9018, 11.2762, 11.8422,
  12.0279, 13.1512, 13.3399, 13.5256, 13.7172, 13.9029, 14.0887, 14.2745, 14.4631, 14.6605, 14.8434, 15.0262,
  16.3381, 16.5268, 16.7184, 16.9012, 17.0899, 17.2756, 17.4643, 17.6501, 17.8416, 18.0274, 18.7762, 19.1507,
  19.3393, 19.5251, 19.7166, 19.9024, 20.0882, 20.2739, 20.4626, 20.8428, 21.0257, 21.5888, 22.3376, 22.5263,
  22.7178, 22.9007, 23.0893, 23.2751, 23.4638, 23.8411, 24.0268, 24.4013, 24.7786, 25.1530, 25.3388, 25.5245,
  25.7161, 25.9019, 26.0876, 26.2734, 26.4620, 29.8405, 30.0263, 31.5240, 32.4586, 32.8417, 33.0275, 33.7763,
  34.5252, 34.7167, 36.0258, 36.7775, 37.1519, 37.3377, 37.5234, 37.7150, 37.9008, 38.0865, 38.4610, 38.8412,
  39.0240, 42.0310, 42.7770, 43.1514, 44.4633, 44.8435, 45.0264, 45.7752, 47.8418, 48.0276, 48.7793, 49.1508,
  49.5253, 49.9026, 50.0883, 50.2741, 50.4628, 51.0288, 51.7747, 52.1462, 52.5235, 53.6497, 53.8413, 54.0241,
  54.7759, 55.1503, 55.5247, 56.2736, 56.6509, 56.8424, 57.0253, 57.7741, 58.1486, 58.5259, 59.2747, 59.6492,
  59.8407, 60.0236, 60.7753, 61.5242, 61.9015, 62.0873, 62.2759, 62.6503, 62.8419, 63.0277, 63.7765, 64.5254,
  65.2771, 65.6515, 65.8402, 66.0259, 66.7777, 67.1521, 67.5265, 67.9010, 68.2754, 68.6527, 68.8414, 69.0271,
  69.7760, 70.1504, 70.5277, 71.2766, 71.6510, 71.8425, 72.0254, 72.7771, 73.1516, 73.5260, 73.9033, 74.2777,
  74.6522, 76.3385, 76.5272, 76.7158, 76.9016, 77.0873, 77.2760, 77.4647, 77.6504, 77.8420, 78.0278, 78.7766,
  79.1510, 79.3397, 79.5254, 79.7170, 79.9028, 80.0885, 80.2743, 80.4629, 80.8432, 81.0260, 82.1087, 82.5266,
  82.7182, 82.9010, 83.0723, 83.2755, 83.4641, 83.8385, 84.0272, 84.7790, 85.1505, 85.3391, 85.5249, 85.7165,
  85.9022, 86.0880, 86.2737, 86.4624, 86.8426, 87.0255, 88.1459, 88.3374, 88.5261, 88.7176, 88.9005, 89.0892,
  89.2749, 89.4636, 89.8409, 90.0296, 90.5898, 91.1528, 91.3386, 91.5244, 91.7159, 91.9017, 92.0874, 92.2761,
  92.4619,
];

/**
 * Pinpoints each note on this browser's decoding (decoders can shift the start by a few
 * milliseconds): the steepest rise of a 3 ms loudness envelope near the expected time.
 */
function refineNotes(L, R, frames, rate) {
  const fh = 128, win = Math.trunc(0.05 * rate / fh), out = new Float64Array(SONG_NOTES.length);
  const env = new Float32Array(2 * win + 3);
  for (let k = 0; k < SONG_NOTES.length; k++) {
    const center = Math.round(SONG_NOTES[k] * rate), s0 = center - (win + 2) * fh;
    if (s0 < 1 || s0 + env.length * fh >= frames) { out[k] = center; continue; }
    let px = (L[s0 - 1] + R[s0 - 1]) * 0.5 * 32768;
    for (let i = 0; i < env.length; i++) {
      let e = 0;
      for (let j = 0; j < fh; j++) {
        const s = s0 + i * fh + j, x = (L[s] + R[s]) * 0.5 * 32768, hp = x - 0.97 * px;
        px = x;
        e += hp * hp;
      }
      env[i] = Math.log(1e-3 + e);
    }
    let best = -1e9, bi = win + 2;
    for (let i = 2; i < env.length; i++) {
      const rise = env[i] - (env[i - 1] + env[i - 2]) * 0.5;
      if (rise > best) { best = rise; bi = i; }
    }
    out[k] = s0 + bi * fh;
  }
  return Array.from(out).sort((a, b) => a - b);
}

// ---------------------------------------------------------------- version 1: classic

/** Pitch steps for the score chime: a major pentatonic scale from C5 to C7, up and back down. */
const CLASSIC_SCALE = [0.5, 0.5612, 0.63, 0.7492, 0.8409, 1.0, 1.1225, 1.2599, 1.4983, 1.6818, 2.0];

class ClassicSounds {
  constructor(muted) { this.muted = muted; }
  isMuted() { return this.muted; }
  setMuted(m) { this.muted = m; }
  hop() { this.play('sfx_hop', 0.45, 1); }
  score(n) {
    const len = CLASSIC_SCALE.length, period = 2 * (len - 1);
    let i = (n - 1) % period;
    if (i >= len) i = period - i;
    this.play('sfx_score', 0.4, CLASSIC_SCALE[i]);
  }
  crash() { this.play('sfx_crash', 0.9, 1); }
  best() { this.play('sfx_best', 0.6, 1); }
  play(name, volume, rate) { if (!this.muted) Sfx.play(name, volume, rate); }
  release() { }
}

// ---------------------------------------------------------------- version 2: piano Prelude

const PIANO_SAMPLES = [48, 54, 60, 66, 72, 78];
/** The five notes of each bar of Bach's Prelude in C (BWV 846, public domain), first 19 bars. */
const PRELUDE_BARS = [
  [60, 64, 67, 72, 76], [60, 62, 69, 74, 77], [59, 62, 67, 74, 77], [60, 64, 67, 72, 76],
  [60, 64, 69, 76, 81], [60, 62, 66, 69, 74], [59, 62, 67, 74, 79], [59, 60, 64, 67, 72],
  [57, 60, 64, 67, 72], [50, 57, 62, 66, 72], [55, 59, 62, 67, 71], [55, 58, 64, 67, 73],
  [53, 57, 62, 69, 74], [53, 56, 62, 65, 71], [52, 55, 60, 67, 72], [52, 53, 57, 60, 65],
  [50, 53, 57, 60, 65], [43, 50, 55, 59, 65], [48, 52, 55, 60, 64],
];
const PRELUDE_PATTERN = [0, 1, 2, 3, 4, 2, 3, 4];
const PRELUDE_LENGTH = PRELUDE_BARS.length * 16;

class PianoSounds {
  constructor(muted) { this.muted = muted; this.notePos = 0; }
  isMuted() { return this.muted; }
  setMuted(m) { this.muted = m; }
  restartSong() { this.notePos = 0; }
  tap() {
    const bar = Math.trunc(this.notePos / 16), inBar = this.notePos % 16;
    const idx = PRELUDE_PATTERN[inBar % 8], note = PRELUDE_BARS[bar][idx];
    this.notePos = (this.notePos + 1) % PRELUDE_LENGTH;
    // The low note that starts each half bar is a little stronger, like a pianist's hand.
    this.playNote(note, idx === 0 ? 0.62 : 0.46);
  }
  playNote(note, volume) {
    if (this.muted) return;
    let s = 0;
    for (let i = 1; i < PIANO_SAMPLES.length; i++) {
      if (Math.abs(note - PIANO_SAMPLES[i]) < Math.abs(note - PIANO_SAMPLES[s])) s = i;
    }
    Sfx.play('piano_' + PIANO_SAMPLES[s], volume, Math.pow(2, (note - PIANO_SAMPLES[s]) / 12));
  }
  noteHits() { return 0; }
  crash() { if (!this.muted) Sfx.play('sfx_crash', 0.9); }
  best() { if (!this.muted) Sfx.play('sfx_best', 0.6); }
  resume() { }
  pause() { }
  release() { }
}

// ---------------------------------------------------------------- version 3: the space song

class SpaceSounds {
  constructor(muted) {
    this.muted = muted;
    this.hitBase = Sfx.songHits;
    Sfx.song({ t: 'mute', v: muted });
  }
  isMuted() { return this.muted; }
  setMuted(m) { this.muted = m; Sfx.song({ t: 'mute', v: m }); }
  restartSong() { Sfx.song({ t: 'rewind' }); }
  tap() { if (!this.muted) Sfx.song({ t: 'tap' }); }
  noteHits() { return Sfx.songHits - this.hitBase; }
  crash() {
    Sfx.song({ t: 'stop' });
    if (!this.muted) Sfx.play('sfx_crash', 0.9);
  }
  best() { if (!this.muted) Sfx.play('sfx_best', 0.6); }
  resume() { Sfx.song({ t: 'reset' }); }
  pause() { Sfx.song({ t: 'reset' }); }
  release() { Sfx.song({ t: 'reset' }); Sfx.song({ t: 'rewind' }); }
}

// ---------------------------------------------------------------- the intro's magic sound

/** Like the MediaPlayer the menu uses for its intro sound. */
class MagicSound {
  constructor() { this.volume = 1; this.playing = null; }
  setVolume(v) { this.volume = v; }
  start() {
    Sfx.unlock();
    this.playing = Sfx.play('sfx_magic', this.volume);
  }
  isPlaying() { return this.playing !== null; }
  pause() { this.stop(); }
  stop() {
    if (this.playing) { try { this.playing.src.stop(); } catch (e) { /* already stopped */ } }
    this.playing = null;
  }
  release() { this.stop(); }
}
