// Shared pieces of Loop Rider (ports of Scenery.java's helpers, Worlds.java and Ui.java).
'use strict';

/** The world behind the rope: ValleyScenery (version 2) or SpaceScenery (version 3). */
class Scenery {
  snowDepth() { return 0; }
  wetness() { return 0; }

  static lerp(a, b, t) { return a + (b - a) * t; }

  static smooth(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  /** Mixes two ARGB colours. */
  static mix(a, b, t) {
    t = Math.max(0, Math.min(1, t));
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, aa = a >>> 24;
    const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255, ba = b >>> 24;
    return (Math.trunc(aa + (ba - aa) * t) << 24) | (Math.trunc(ar + (br - ar) * t) << 16)
      | (Math.trunc(ag + (bg - ag) * t) << 8) | Math.trunc(ab + (bb - ab) * t);
  }
}

/**
 * The size unit for any screen: the width a phone held upright would have at this height.
 * On phones (tall screens) it is simply the width, so they look exactly like the Android app;
 * on tablets, laptops and wide windows the ring, text and buttons keep a phone's proportions to
 * the screen's height, and the extra width just shows more of the world.
 */
const PHONE_SHAPE = 1.75;   // height / width of the squarest common phone (16:9)
function unitOf(W, H) { return Math.min(W, H / PHONE_SHAPE); }

/** The three versions of Loop Rider; each keeps its own best score. */
const Worlds = {
  CLASSIC: 1, VALLEY: 2, SPACE: 3,
  key(world) { return world === 1 ? 'best_classic' : world === 2 ? 'best_valley' : 'best_space'; },
  best(world) {
    const key = this.key(world);
    // Version 1 of the web game kept its best under "best".
    if (world === 1 && !Prefs.contains(key)) {
      try { return parseInt(localStorage.getItem('best') || '0', 10) || 0; } catch (e) { return 0; }
    }
    return Prefs.getInt(key, 0);
  },
  saveBest(world, best) { Prefs.putInt(this.key(world), best); },
};

/**
 * The "worlds" button in the top-left corner of the game screens: back to the world picker.
 * U is the screen's size unit (see unitOf).
 */
const Ui = {
  onWorldsButton(x, y, U) {
    const r = U * 0.09, dx = x - (U * 0.1 + Safe.left), dy = y - (U * 0.1 + Safe.top);
    return dx * dx + dy * dy <= r * r;
  },
  /** A small 2 × 2 grid of rounded squares, the same size as the mute button opposite. */
  drawWorldsButton(c, fill, r, U, color, alpha) {
    const cx = U * 0.1 + Safe.left, cy = U * 0.1 + Safe.top, u = U * 0.012;
    const s = u * 2.1, gap = u * 0.9;
    fill.setStyle(Paint.Style.FILL);
    fill.setColor(color);
    fill.setAlpha(alpha);
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const left = cx - gap / 2 - s + i * (s + gap), top = cy - gap / 2 - s + j * (s + gap);
        r.set(left, top, left + s, top + s);
        c.drawRoundRect(r, u * 0.6, u * 0.6, fill);
      }
    }
    fill.setAlpha(255);
  },
};
