// A small copy of the parts of Android's drawing API that Loop Rider uses (Canvas, Paint, Path,
// PathMeasure, gradients, Color, Typeface, java.util.Random), drawn with the HTML canvas. The game's
// Android code is ported to JavaScript almost line for line on top of this, so the web version
// draws exactly what the Android app draws. All coordinates are in device pixels, like on Android.
'use strict';

// ---------------------------------------------------------------- colours (ARGB ints, like Android)

const Color = {
  WHITE: 0xFFFFFFFF | 0,
  BLACK: 0xFF000000 | 0,
  TRANSPARENT: 0,
  argb(a, r, g, b) { return ((a & 255) << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255); },
  rgb(r, g, b) { return (255 << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255); },
  alpha(c) { return c >>> 24; },
  red(c) { return (c >> 16) & 255; },
  green(c) { return (c >> 8) & 255; },
  blue(c) { return c & 255; },
};

const cssCache = new Map();
/** CSS colour for an ARGB int, times an extra alpha (0..1). */
function css(c, alpha = 1) {
  const a = ((c >>> 24) / 255) * alpha;
  if (alpha === 1) {
    const hit = cssCache.get(c | 0);
    if (hit) return hit;
  }
  const s = `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${Math.round(a * 1000) / 1000})`;
  if (alpha === 1 && cssCache.size < 4096) cssCache.set(c | 0, s);
  return s;
}

// ---------------------------------------------------------------- typefaces

const SANS = "-apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', Arial, sans-serif";
const SERIF = "Georgia, 'Noto Serif', 'Times New Roman', serif";

const Typeface = {
  NORMAL: 0, BOLD: 1, ITALIC: 2, BOLD_ITALIC: 3,
  create(family, style) {
    let weight = 400;
    if (family === 'sans-serif-light') weight = 300;
    else if (family === 'sans-serif-thin') weight = 200;
    else if (family === 'sans-serif-medium') weight = 500;
    if (style & 1) weight = 700;
    return { stack: family === 'serif' ? SERIF : SANS, weight, italic: (style & 2) !== 0 };
  },
};
Typeface.DEFAULT = Typeface.create('sans-serif', 0);

// ---------------------------------------------------------------- shaders

const Shader = { TileMode: { CLAMP: 'clamp', REPEAT: 'repeat', MIRROR: 'mirror' } };
const gradCtx = document.createElement('canvas').getContext('2d');

function stopsOf(colors, positions) {
  const n = colors.length;
  return colors.map((c, i) => [positions ? positions[i] : (n === 1 ? 0 : i / (n - 1)), c]);
}

class Matrix {
  constructor() { this.tx = 0; this.ty = 0; }
  setTranslate(x, y) { this.tx = x; this.ty = y; }
  reset() { this.tx = 0; this.ty = 0; }
}

class LinearGradient {
  // (x0, y0, x1, y1, int[] colors, float[] positions | null, tile) or (x0, y0, x1, y1, c0, c1, tile)
  constructor(x0, y0, x1, y1, a, b) {
    this.g = [x0, y0, x1, y1];
    this.stops = Array.isArray(a) || ArrayBuffer.isView(a) ? stopsOf(Array.from(a), b ? Array.from(b) : null)
      : [[0, a], [1, b]];
    this.tx = 0; this.ty = 0; this.cg = null;
  }
  setLocalMatrix(m) { this.tx = m ? m.tx : 0; this.ty = m ? m.ty : 0; this.cg = null; }
  canvasGradient() {
    if (this.cg) return this.cg;
    const [x0, y0, x1, y1] = this.g;
    const g = gradCtx.createLinearGradient(x0 + this.tx, y0 + this.ty, x1 + this.tx, y1 + this.ty);
    for (const [p, c] of this.stops) g.addColorStop(Math.min(1, Math.max(0, p)), css(c));
    return (this.cg = g);
  }
}

class RadialGradient {
  // (cx, cy, r, int[] colors, float[] positions | null, tile) or (cx, cy, r, c0, c1, tile)
  constructor(cx, cy, r, a, b) {
    this.g = [cx, cy, Math.max(r, 1e-6)];
    this.stops = Array.isArray(a) || ArrayBuffer.isView(a) ? stopsOf(Array.from(a), b ? Array.from(b) : null)
      : [[0, a], [1, b]];
    this.tx = 0; this.ty = 0; this.cg = null;
  }
  setLocalMatrix(m) { this.tx = m ? m.tx : 0; this.ty = m ? m.ty : 0; this.cg = null; }
  canvasGradient() {
    if (this.cg) return this.cg;
    const [cx, cy, r] = this.g;
    const g = gradCtx.createRadialGradient(cx + this.tx, cy + this.ty, 0, cx + this.tx, cy + this.ty, r);
    for (const [p, c] of this.stops) g.addColorStop(Math.min(1, Math.max(0, p)), css(c));
    return (this.cg = g);
  }
}

const PorterDuff = { Mode: { ADD: 'lighter', SRC_OVER: 'source-over', SCREEN: 'screen' } };
class PorterDuffXfermode { constructor(mode) { this.op = mode; } }

// ---------------------------------------------------------------- paint

class Paint {
  constructor(src) {
    if (src instanceof Paint) { Object.assign(this, src); return; }
    this.color = 0xFF000000 | 0;
    this.style = 'FILL';
    this.strokeWidth = 0;
    this.cap = 'butt';
    this.join = 'miter';
    this.shader = null;
    this.textSize = 12;
    this.typeface = Typeface.DEFAULT;
    this.align = 'left';
    this.letterSpacing = 0;
    this.shadow = null;
    this.op = 'source-over';
  }
  setAntiAlias() { }
  setDither() { }
  setFilterBitmap() { }
  setColor(c) { this.color = c | 0; }
  getColor() { return this.color; }
  setARGB(a, r, g, b) { this.color = Color.argb(a, r, g, b); }
  setAlpha(a) { this.color = (this.color & 0xFFFFFF) | ((Math.max(0, Math.min(255, a | 0))) << 24); }
  getAlpha() { return this.color >>> 24; }
  setStyle(s) { this.style = s; }
  getStyle() { return this.style; }
  setStrokeWidth(w) { this.strokeWidth = w; }
  getStrokeWidth() { return this.strokeWidth; }
  setStrokeCap(c) { this.cap = c; }
  setStrokeJoin(j) { this.join = j; }
  setShader(s) { this.shader = s; return s; }
  getShader() { return this.shader; }
  setTextSize(s) { this.textSize = s; }
  getTextSize() { return this.textSize; }
  setTypeface(t) { this.typeface = t || Typeface.DEFAULT; return t; }
  setTextAlign(a) { this.align = a; }
  setLetterSpacing(s) { this.letterSpacing = s; }
  setShadowLayer(radius, dx, dy, color) { this.shadow = radius > 0 ? { radius, dx, dy, color: color | 0 } : null; }
  clearShadowLayer() { this.shadow = null; }
  setXfermode(x) { this.op = x ? x.op : 'source-over'; return x; }
  setMaskFilter() { }
  font() {
    const t = this.typeface;
    return `${t.italic ? 'italic ' : ''}${t.weight} ${this.textSize}px ${t.stack}`;
  }
  /** Width of the text, letter spacing included, like Android. */
  measureText(text) {
    text = String(text);
    gradCtx.font = this.font();
    const w = gradCtx.measureText(text).width;
    return w + this.letterSpacing * this.textSize * [...text].length;
  }
}
Paint.ANTI_ALIAS_FLAG = 1;
Paint.DITHER_FLAG = 4;
Paint.FILTER_BITMAP_FLAG = 2;
Paint.Style = { FILL: 'FILL', STROKE: 'STROKE', FILL_AND_STROKE: 'FILL_AND_STROKE' };
Paint.Cap = { BUTT: 'butt', ROUND: 'round', SQUARE: 'square' };
Paint.Join = { MITER: 'miter', ROUND: 'round', BEVEL: 'bevel' };
Paint.Align = { LEFT: 'left', CENTER: 'center', RIGHT: 'right' };

// ---------------------------------------------------------------- rectangles and paths

class RectF {
  constructor(l = 0, t = 0, r = 0, b = 0) { this.left = l; this.top = t; this.right = r; this.bottom = b; }
  set(l, t, r, b) {
    if (l instanceof RectF) { this.left = l.left; this.top = l.top; this.right = l.right; this.bottom = l.bottom; }
    else { this.left = l; this.top = t; this.right = r; this.bottom = b; }
  }
  width() { return this.right - this.left; }
  height() { return this.bottom - this.top; }
  centerX() { return (this.left + this.right) / 2; }
  centerY() { return (this.top + this.bottom) / 2; }
  contains(x, y) { return x >= this.left && x < this.right && y >= this.top && y < this.bottom; }
  inset(dx, dy) { this.left += dx; this.top += dy; this.right -= dx; this.bottom -= dy; }
  offset(dx, dy) { this.left += dx; this.right += dx; this.top += dy; this.bottom += dy; }
}

function roundRectInto(p, l, t, r, b, rx, ry) {
  rx = Math.min(rx, (r - l) / 2); ry = Math.min(ry, (b - t) / 2);
  p.moveTo(l + rx, t);
  p.lineTo(r - rx, t);
  p.ellipse(r - rx, t + ry, rx, ry, 0, -Math.PI / 2, 0);
  p.lineTo(r, b - ry);
  p.ellipse(r - rx, b - ry, rx, ry, 0, 0, Math.PI / 2);
  p.lineTo(l + rx, b);
  p.ellipse(l + rx, b - ry, rx, ry, 0, Math.PI / 2, Math.PI);
  p.lineTo(l, t + ry);
  p.ellipse(l + rx, t + ry, rx, ry, 0, Math.PI, Math.PI * 1.5);
  p.closePath();
}

class Path {
  constructor() { this.reset(); this.rule = 'nonzero'; }
  reset() { this.p = new Path2D(); this.cmds = []; this.lx = 0; this.ly = 0; this.sx = 0; this.sy = 0; }
  rewind() { this.reset(); }
  isEmpty() { return this.cmds.length === 0; }
  setFillType(t) { this.rule = t; }
  moveTo(x, y) { this.p.moveTo(x, y); this.cmds.push(['M', x, y]); this.lx = this.sx = x; this.ly = this.sy = y; }
  lineTo(x, y) {
    if (!this.cmds.length) this.moveTo(0, 0);
    this.p.lineTo(x, y); this.cmds.push(['L', x, y]); this.lx = x; this.ly = y;
  }
  rLineTo(dx, dy) { this.lineTo(this.lx + dx, this.ly + dy); }
  quadTo(x1, y1, x2, y2) {
    if (!this.cmds.length) this.moveTo(0, 0);
    this.p.quadraticCurveTo(x1, y1, x2, y2); this.cmds.push(['Q', x1, y1, x2, y2]); this.lx = x2; this.ly = y2;
  }
  cubicTo(x1, y1, x2, y2, x3, y3) {
    if (!this.cmds.length) this.moveTo(0, 0);
    this.p.bezierCurveTo(x1, y1, x2, y2, x3, y3); this.cmds.push(['C', x1, y1, x2, y2, x3, y3]); this.lx = x3; this.ly = y3;
  }
  close() { this.p.closePath(); this.cmds.push(['Z']); this.lx = this.sx; this.ly = this.sy; }
  addCircle(x, y, r, dir) {
    this.p.moveTo(x + r, y); this.p.arc(x, y, r, 0, Math.PI * 2, dir === 'CCW'); this.p.closePath();
    this.cmds.push(['O']);
  }
  addOval(rect, dir) {
    const cx = rect.centerX(), cy = rect.centerY(), rx = rect.width() / 2, ry = rect.height() / 2;
    this.p.moveTo(cx + rx, cy); this.p.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2, dir === 'CCW');
    this.p.closePath(); this.cmds.push(['O']);
  }
  addRect(l, t, r, b, dir) {
    if (l instanceof RectF) { dir = t; ({ left: l, top: t, right: r, bottom: b } = l); }
    if (dir === 'CCW') { this.p.moveTo(l, t); this.p.lineTo(l, b); this.p.lineTo(r, b); this.p.lineTo(r, t); this.p.closePath(); }
    else this.p.rect(l, t, r - l, b - t);
    this.cmds.push(['O']);
  }
  addRoundRect(rect, rx, ry) {
    roundRectInto(this.p, rect.left, rect.top, rect.right, rect.bottom, rx, ry);
    this.cmds.push(['O']);
  }
  addPath(other) { this.p.addPath(other.p); this.cmds.push(...other.cmds); }
}
Path.Direction = { CW: 'CW', CCW: 'CCW' };
Path.FillType = { WINDING: 'nonzero', EVEN_ODD: 'evenodd' };

/** Length, position and pieces along a path made of lines and curves (curves are flattened). */
class PathMeasure {
  constructor(path) {
    const pts = [];
    let x = 0, y = 0;
    for (const c of path.cmds) {
      if (c[0] === 'M') { x = c[1]; y = c[2]; if (!pts.length) pts.push([x, y]); }
      else if (c[0] === 'L') { x = c[1]; y = c[2]; pts.push([x, y]); }
      else if (c[0] === 'Q') {
        for (let i = 1; i <= 48; i++) {
          const t = i / 48, u = 1 - t;
          pts.push([u * u * x + 2 * u * t * c[1] + t * t * c[3], u * u * y + 2 * u * t * c[2] + t * t * c[4]]);
        }
        x = c[3]; y = c[4];
      } else if (c[0] === 'C') {
        for (let i = 1; i <= 96; i++) {
          const t = i / 96, u = 1 - t;
          pts.push([u * u * u * x + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5],
            u * u * u * y + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6]]);
        }
        x = c[5]; y = c[6];
      }
    }
    this.pts = pts;
    this.acc = [0];
    for (let i = 1; i < pts.length; i++) {
      this.acc.push(this.acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
  }
  getLength() { return this.acc[this.acc.length - 1] || 0; }
  locate(d) {
    const a = this.acc, n = a.length;
    d = Math.max(0, Math.min(this.getLength(), d));
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= d) lo = m; else hi = m; }
    const seg = a[hi] - a[lo] || 1, t = (d - a[lo]) / seg;
    const p = this.pts[lo], q = this.pts[hi];
    return { i: lo, x: p[0] + (q[0] - p[0]) * t, y: p[1] + (q[1] - p[1]) * t, tx: (q[0] - p[0]) / seg, ty: (q[1] - p[1]) / seg };
  }
  getPosTan(d, pos, tan) {
    if (this.pts.length < 2) return false;
    const l = this.locate(d);
    if (pos) { pos[0] = l.x; pos[1] = l.y; }
    if (tan) { tan[0] = l.tx; tan[1] = l.ty; }
    return true;
  }
  getSegment(start, end, dst, startWithMoveTo = true) {
    if (this.pts.length < 2 || end <= start) return false;
    const a = this.locate(start), b = this.locate(end);
    if (startWithMoveTo) dst.moveTo(a.x, a.y); else dst.lineTo(a.x, a.y);
    for (let i = a.i + 1; i <= b.i; i++) dst.lineTo(this.pts[i][0], this.pts[i][1]);
    dst.lineTo(b.x, b.y);
    return true;
  }
}

// ---------------------------------------------------------------- canvas

const layerPool = [];

class Canvas {
  constructor(ctx) {
    this.ctx = ctx;
    this.stack = [];
    this.alphaMul = 1;
  }
  static offscreen(w, h) {
    const el = document.createElement('canvas');
    el.width = Math.max(1, w | 0); el.height = Math.max(1, h | 0);
    return { el, c: new Canvas(el.getContext('2d', { willReadFrequently: true })) };
  }
  getWidth() { return this.ctx.canvas.width; }
  getHeight() { return this.ctx.canvas.height; }

  save() { this.ctx.save(); this.stack.push(null); return this.stack.length; }
  saveLayerAlpha(l, t, r, b, alpha) {
    if (l instanceof RectF) { alpha = t; ({ left: l, top: t, right: r, bottom: b } = l); }
    const parent = this.ctx, W = parent.canvas.width, H = parent.canvas.height;
    const m = parent.getTransform();
    const xs = [l, r, r, l].map((x, i) => m.a * x + m.c * [t, t, b, b][i] + m.e);
    const ys = [l, r, r, l].map((x, i) => m.b * x + m.d * [t, t, b, b][i] + m.f);
    const bx0 = Math.max(0, Math.floor(Math.min(...xs)) - 1), by0 = Math.max(0, Math.floor(Math.min(...ys)) - 1);
    const bx1 = Math.min(W, Math.ceil(Math.max(...xs)) + 1), by1 = Math.min(H, Math.ceil(Math.max(...ys)) + 1);
    let el = layerPool.pop();
    if (!el) el = document.createElement('canvas');
    if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
    const ctx = el.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(m);
    this.stack.push({ el, parent, alpha: alpha / 255, box: [bx0, by0, bx1, by1] });
    this.ctx = ctx;
    return this.stack.length;
  }
  restore() {
    const top = this.stack.pop();
    if (top === undefined) return;
    if (top === null) { this.ctx.restore(); return; }
    const p = top.parent, [x0, y0, x1, y1] = top.box;
    p.save();
    p.setTransform(1, 0, 0, 1, 0, 0);
    p.globalAlpha = top.alpha;
    p.globalCompositeOperation = 'source-over';
    if (x1 > x0 && y1 > y0) p.drawImage(top.el, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    p.restore();
    layerPool.push(top.el);
    this.ctx = p;
  }
  restoreToCount(n) { while (this.stack.length >= n && this.stack.length) this.restore(); }
  translate(x, y) { this.ctx.translate(x, y); }
  scale(sx, sy, px, py) {
    if (sy === undefined) sy = sx;
    if (px !== undefined) { this.ctx.translate(px, py); this.ctx.scale(sx, sy); this.ctx.translate(-px, -py); }
    else this.ctx.scale(sx, sy);
  }
  rotate(deg, px, py) {
    const a = deg * Math.PI / 180;
    if (px !== undefined) { this.ctx.translate(px, py); this.ctx.rotate(a); this.ctx.translate(-px, -py); }
    else this.ctx.rotate(a);
  }
  clipRect(l, t, r, b) {
    if (l instanceof RectF) ({ left: l, top: t, right: r, bottom: b } = l);
    this.ctx.beginPath(); this.ctx.rect(l, t, r - l, b - t); this.ctx.clip();
  }
  clipPath(path) { this.ctx.clip(path.p, path.rule); }

  /** Sets up the context for a paint; returns false when there is nothing to draw. */
  apply(paint, stroke) {
    const ctx = this.ctx;
    const a = (paint.color >>> 24) / 255;
    if (a <= 0) return false;
    ctx.globalCompositeOperation = paint.op;
    if (paint.shader) {
      ctx.globalAlpha = a;
      const g = paint.shader.canvasGradient();
      if (stroke) ctx.strokeStyle = g; else ctx.fillStyle = g;
    } else {
      ctx.globalAlpha = 1;
      if (stroke) ctx.strokeStyle = css(paint.color); else ctx.fillStyle = css(paint.color);
    }
    if (stroke) {
      ctx.lineWidth = paint.strokeWidth > 0 ? paint.strokeWidth : 1;
      ctx.lineCap = paint.cap;
      ctx.lineJoin = paint.join;
    }
    if (paint.shadow) {
      const s = paint.shadow;
      ctx.shadowBlur = s.radius * 1.15;
      ctx.shadowOffsetX = s.dx;
      ctx.shadowOffsetY = s.dy;
      ctx.shadowColor = css(s.color);
    } else if (ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY) {
      ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
    }
    return true;
  }
  paintShape(p2d, paint, rule) {
    const st = paint.style;
    if (st !== 'STROKE' && this.apply(paint, false)) this.ctx.fill(p2d, rule || 'nonzero');
    if (st !== 'FILL' && this.apply(paint, true)) this.ctx.stroke(p2d);
  }
  drawPath(path, paint) { this.paintShape(path.p, paint, path.rule); }
  drawCircle(x, y, r, paint) {
    if (r <= 0) return;
    const p = new Path2D(); p.arc(x, y, r, 0, Math.PI * 2); this.paintShape(p, paint);
  }
  drawOval(l, t, r, b, paint) {
    if (l instanceof RectF) { paint = t; ({ left: l, top: t, right: r, bottom: b } = l); }
    const rx = Math.abs(r - l) / 2, ry = Math.abs(b - t) / 2;
    if (rx <= 0 || ry <= 0) return;
    const p = new Path2D(); p.ellipse((l + r) / 2, (t + b) / 2, rx, ry, 0, 0, Math.PI * 2); this.paintShape(p, paint);
  }
  drawRect(l, t, r, b, paint) {
    if (l instanceof RectF) { paint = t; ({ left: l, top: t, right: r, bottom: b } = l); }
    const p = new Path2D(); p.rect(l, t, r - l, b - t); this.paintShape(p, paint);
  }
  drawRoundRect(l, t, r, b, rx, ry, paint) {
    if (l instanceof RectF) { paint = b; ry = r; rx = t; ({ left: l, top: t, right: r, bottom: b } = l); }
    const p = new Path2D(); roundRectInto(p, l, t, r, b, rx, ry); this.paintShape(p, paint);
  }
  drawArc(oval, start, sweep, useCenter, paint) {
    const cx = oval.centerX(), cy = oval.centerY(), rx = Math.abs(oval.width() / 2), ry = Math.abs(oval.height() / 2);
    if (rx <= 0 || ry <= 0 || sweep === 0) return;
    const p = new Path2D();
    const a0 = start * Math.PI / 180, a1 = (start + sweep) * Math.PI / 180;
    if (useCenter) p.moveTo(cx, cy);
    p.ellipse(cx, cy, rx, ry, 0, a0, a1, sweep < 0);
    if (useCenter) p.closePath();
    this.paintShape(p, paint);
  }
  drawLine(x0, y0, x1, y1, paint) {
    if (!this.apply(paint, true)) return;
    const ctx = this.ctx;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  drawColor(color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.fillStyle = css(color);
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }
  drawText(text, x, y, paint) {
    text = String(text);
    const ctx = this.ctx;
    const fill = paint.style !== 'STROKE', stroke = paint.style !== 'FILL';
    ctx.font = paint.font();
    ctx.textBaseline = 'alphabetic';
    const sp = paint.letterSpacing * paint.textSize;
    const draw = (s, px) => {
      if (fill && this.apply(paint, false)) ctx.fillText(s, px, y);
      if (stroke && this.apply(paint, true)) ctx.strokeText(s, px, y);
    };
    if (!sp) {
      ctx.textAlign = paint.align;
      draw(text, x);
      return;
    }
    // Letter spacing, drawn letter by letter so it looks the same in every browser.
    ctx.textAlign = 'left';
    const chars = [...text], widths = chars.map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((s, w) => s + w, 0) + sp * chars.length;
    let px = paint.align === 'center' ? x - total / 2 : paint.align === 'right' ? x - total : x;
    px += sp / 2;
    for (let i = 0; i < chars.length; i++) {
      draw(chars[i], px);
      px += widths[i] + sp;
    }
  }
}

// ---------------------------------------------------------------- java.util.Random (same numbers)

class JRandom {
  constructor(seed) {
    if (seed === undefined) seed = Math.floor(Math.random() * 2 ** 47);
    this.setSeed(seed);
    this.haveG = false;
  }
  setSeed(seed) {
    // (seed ^ 0x5DEECE66D) & (2^48 - 1), kept as two 24-bit halves.
    const lo = seed % 16777216, hi = Math.floor(seed / 16777216) % 16777216;
    this.lo = ((lo ^ 0xECE66D) & 0xFFFFFF) >>> 0;
    this.hi = ((hi ^ 0x5DE) & 0xFFFFFF) >>> 0;
    this.haveG = false;
  }
  next(bits) {
    const lo = this.lo * 0xECE66D + 0xB;
    const carry = Math.floor(lo / 16777216);
    const mid = (this.hi * 0xECE66D + this.lo * 0x5DE + carry) % 16777216;
    this.lo = lo % 16777216;
    this.hi = mid;
    const v = Math.floor((this.hi * 16777216 + this.lo) / 2 ** (48 - bits));
    return bits === 32 ? v | 0 : v;
  }
  nextInt(bound) {
    if (bound === undefined) return this.next(32);
    if ((bound & -bound) === bound) return Math.floor(bound * this.next(31) / 2147483648);
    let bits, val;
    do {
      bits = this.next(31);
      val = bits % bound;
    } while (bits - val + (bound - 1) > 2147483647);
    return val;
  }
  nextFloat() { return this.next(24) / 16777216; }
  nextDouble() { return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992; }
  nextBoolean() { return this.next(1) !== 0; }
  nextGaussian() {
    if (this.haveG) { this.haveG = false; return this.nextG; }
    let v1, v2, s;
    do {
      v1 = 2 * this.nextDouble() - 1;
      v2 = 2 * this.nextDouble() - 1;
      s = v1 * v1 + v2 * v2;
    } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2 * Math.log(s) / s);
    this.nextG = v2 * m;
    this.haveG = true;
    return v1 * m;
  }
}

// ---------------------------------------------------------------- settings, safe area, haptics

const Prefs = {
  get(k) { try { return localStorage.getItem('lr.' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('lr.' + k, String(v)); } catch (e) { /* storage unavailable */ } },
  contains(k) { return this.get(k) !== null; },
  getInt(k, d) { const v = this.get(k); return v === null ? d : (parseInt(v, 10) || 0); },
  getBoolean(k, d) { const v = this.get(k); return v === null ? d : v === 'true'; },
  putInt(k, v) { this.set(k, v | 0); },
  putBoolean(k, v) { this.set(k, !!v); },
};

/** The notch / Dynamic Island / status bar, in device pixels: keep the corner buttons below it. */
const Safe = { top: 0, right: 0, left: 0, bottom: 0 };

function haptic() {
  try { if (navigator.vibrate) navigator.vibrate(25); } catch (e) { /* not supported */ }
}

/** Android's View.post(): run on the next turn, after the current frame. */
function post(fn) { setTimeout(fn, 0); }
