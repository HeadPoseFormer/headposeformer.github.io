// "How HeadPoseFormer works": six large figures, drawn live from the model's own values for the hero motion.
import { motionFeatures, angleDeg, qmul } from "./model.js";
import { viewAngles, yprToQuat } from "./motion.js";
import { palette, alpha } from "./theme.js";

const font = (px, w = 500) => `${w} ${px}px "Bricolage Grotesque", system-ui, sans-serif`;
const GROUPS = [
  { name: "Angular velocity ω", short: "ω", idx: [0, 1, 2], key: "fOmega" },
  { name: "Tilt", short: "tilt", idx: [3, 4, 5], key: "fTilt" },
  { name: "Speed |ω|", short: "|ω|", idx: [6], key: "fSpeed" },
  { name: "Angular acceleration Δω", short: "Δω", idx: [7, 8, 9], key: "fAcc" },
];
const QCOL = (p) => [p.ink, p.cv, p.fOmega, p.fAcc];

const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => 1 - Math.pow(1 - clamp01(x), 3);
export const seg = (p, a, b) => clamp01((p - a) / (b - a));

class Fig {
  constructor(canvas) { this.canvas = canvas; this.c = canvas.getContext("2d"); this.t0 = null; this.resize(); }
  // build-in animation: starts once the figure is well inside the viewport
  start() { if (this.t0 == null) this.t0 = performance.now(); }
  prog(dur) { if (REDUCED) return 1; if (this.t0 == null) return 0; return ease((performance.now() - this.t0) / dur); }
  animating() { return !REDUCED && (this.t0 == null || performance.now() - this.t0 < 4000); }
  sweep(p, x0 = 0) {
    // clip everything to the left of a moving front, and draw the front as a thin scan line
    const c = this.c, x = x0 + (this.W - x0) * p;
    c.save(); c.beginPath(); c.rect(0, 0, x, this.H); c.clip();
    return () => {
      c.restore();
      if (p > 0 && p < 1) { this.line([[x, 8], [x, this.H - 8]], alpha(this.p.predict, 0.7 * (1 - p) + 0.2), 2); }
    };
  }
  resize() {
    const r = this.canvas.getBoundingClientRect(); this.dpr = Math.min(devicePixelRatio, 2);
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr)); this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
  }
  begin() {
    const c = this.c; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.W, this.H);
    this.p = palette(); this.small = this.W < 640; return c;
  }
  text(t, x, y, { size = 13, weight = 500, color, align = "left", base = "alphabetic" } = {}) {
    const c = this.c; c.font = font(this.small ? size * 0.92 : size, weight); c.fillStyle = color || this.p.muted;
    c.textAlign = align; c.textBaseline = base; c.fillText(t, x, y); c.textAlign = "left"; c.textBaseline = "alphabetic";
  }
  line(pts, color, width = 2, dash) {
    const c = this.c; c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash || []); c.lineJoin = "round"; c.lineCap = "round";
    c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); c.setLineDash([]);
  }
  dot(x, y, r, color) { const c = this.c; c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill(); }
  hline(x0, x1, y, color = this.p.grid) { this.line([[x0, y], [x1, y]], color, 1); }
}

// keep quaternions on one hemisphere so the curves are continuous
const align = (qs, ref) => qs.map((q) => (q[0] * ref[0] + q[1] * ref[1] + q[2] * ref[2] + q[3] * ref[3] < 0 ? q.map((v) => -v) : q));

// 1 ─ timeline: 4 s of context (3 s unused, 1 s input) and the 200 ms forecast, with a magnified future
export class TaskFig extends Fig {
  draw(st) {
    const c = this.begin(), p = this.p, W = this.W, H = this.H;
    const done = this.sweep(this.prog(1900));
    const ctx = align(st.context, st.context[st.context.length - 1]);
    const now = ctx[ctx.length - 1];
    const fc = align(st.result.forecast, now), tr = align(st.truth || [], now);
    const L = 54, R = 22, T = this.small ? 70 : 64, B = 52;
    const xa = L, xb = L + (W - L - R) * (this.small ? 0.22 : 0.27), xc = L + (W - L - R) * (this.small ? 0.62 : 0.66), xd = W - R;
    const X = (tsec) => tsec <= -1 ? xa + ((tsec + 4) / 3) * (xb - xa - 10)
      : tsec <= 0 ? xb + 10 + ((tsec + 1) / 1) * (xc - xb - 20) : xc + 10 + (tsec / 0.2) * (xd - xc - 10);
    let lo = 1, hi = -1;
    for (const q of [...ctx, ...fc, ...tr]) for (const v of q) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const pad = (hi - lo) * 0.12 + 0.02; lo -= pad; hi += pad;
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    // regions
    c.fillStyle = alpha(p.ink, p.dark ? 0.03 : 0.025); c.fillRect(xa, T, xb - 10 - xa, H - T - B);
    c.fillStyle = alpha(p.cv, 0.08); c.fillRect(xb + 10, T, xc - 10 - (xb + 10), H - T - B);
    c.fillStyle = alpha(p.predict, 0.09); c.fillRect(xc + 10, T, xd - xc - 10, H - T - B);
    const lab = this.small ? ["unused 3 s", "input: 100", "forecast: 20"] : ["3 s provided but not used", "Model input: 100 samples, 1 s", "Forecast: 20 samples, 200 ms"];
    this.text(lab[0], (xa + xb - 10) / 2, T - 14, { align: "center", weight: 600 });
    this.text(lab[1], (xb + xc) / 2, T - 14, { align: "center", weight: 650, color: p.cv });
    this.text(lab[2], (xc + 10 + xd) / 2, T - 14, { align: "center", weight: 650, color: p.predict });
    // axis breaks
    for (const xx of [xb, xc]) {
      c.strokeStyle = p.muted; c.lineWidth = 1.4;
      for (const dx of [-4, 4]) { c.beginPath(); c.moveTo(xx + dx - 3, H - B + 6); c.lineTo(xx + dx + 3, H - B - 6); c.stroke(); }
      this.line([[xx, T], [xx, H - B]], alpha(p.muted, 0.35), 1, [3, 4]);
    }
    // ticks
    const ticks = [[-4, "−4 s"], [-3, "−3 s"], [-2, "−2 s"], [-1, "−1 s"], [-0.5, "−0.5 s"], [0, "now"], [0.1, "+100 ms"], [0.2, "+200 ms"]];
    for (const [t, s] of ticks) { if (this.small && (t === -3 || t === -2 || t === 0.1)) continue; this.text(s, X(t), H - B + 22, { align: t === 0.2 ? "right" : "center" }); }
    // zero line and components
    const n = ctx.length, cols = QCOL(p), names = ["w", "x", "y", "z"], ends = [];
    for (let k = 0; k < 4; k++) {
      const seg1 = [], seg2 = [];
      for (let i = 0; i < n; i++) { const t = (i - (n - 1)) / 100; (t <= -1 ? seg1 : seg2).push([X(t), Y(ctx[i][k])]); }
      this.line(seg1, alpha(cols[k], 0.4), 1.6);
      this.line(seg2, cols[k], 2.2);
      const fut = [[X(0), Y(now[k])], ...fc.map((q, h) => [X((h + 1) / 100), Y(q[k])])];
      this.line(fut, p.predict, 2.6);
      tr.forEach((q, h) => { if (h % 2 === 1) this.dot(X((h + 1) / 100), Y(q[k]), 2.4, p.ink); });
      ends.push([names[k], cols[k], Y(fc[19][k]), Y(ctx[0][k])]);
    }
    // component labels at both ends, nudged apart so they never overlap
    const spread = (arr, idx) => {
      const o = arr.map((e) => ({ e, y: e[idx] })).sort((a, b) => a.y - b.y);
      for (let i = 1; i < o.length; i++) if (o[i].y - o[i - 1].y < 14) o[i].y = o[i - 1].y + 14;
      return o;
    };
    spread(ends, 2).forEach(({ e, y }) => this.text(e[0], X(0.2) + 6, y + 4, { color: e[1], weight: 700 }));
    spread(ends, 3).forEach(({ e, y }) => this.text(e[0], xa - 14, y + 4, { color: alpha(e[1], 0.75), weight: 700, align: "right" }));
    this.dot(X(0), Y(now[0]), 3.5, p.ink);
    done();
  }
}

// 2 ─ heading invariance: the same motion, turned to face another way
export class InvarianceFig extends Fig {
  draw(st, yawDeg, caption) {
    const c = this.begin(), p = this.p, W = this.W, H = this.H;
    const base = st.context.slice(-100);
    const r = yprToQuat((yawDeg * Math.PI) / 180, 0, 0);
    const turned = base.map((q) => qmul(r, q));
    const fBase = motionFeatures(base), fTurn = motionFeatures(turned);
    let dQ = 0, dF = 0;
    const A = align(base, base[99]), B = align(turned, turned[99]);
    for (let i = 0; i < 100; i++) for (let k = 0; k < 4; k++) dQ = Math.max(dQ, Math.abs(A[i][k] - B[i][k]));
    for (let i = 0; i < fBase.length; i++) dF = Math.max(dF, Math.abs(fBase[i] - fTurn[i]));
    const small = this.small, T = 46, Bm = 34;
    const done = this.sweep(this.prog(1700));
    const compassW = small ? 0 : Math.min(230, W * 0.2);
    const gap = 30, plotW = (W - compassW - gap * (small ? 1 : 2) - 60) / 2;
    let x1 = 34 + compassW + (small ? 0 : gap + 20), x2 = x1 + plotW + gap, pw = plotW;
    // on phones the two plots stack: raw on top, features below
    const rawT = T, rawB = small ? H / 2 - 18 : H - Bm, featT = small ? H / 2 + 26 : T, featB = H - Bm;
    if (small) { x1 = 30; x2 = 12; pw = W - 42; }
    // compass with the player's heading
    if (!small) {
      const cx = 22 + compassW / 2, cy = H / 2 + 6, R = Math.min(compassW - 30, H - 90) / 2 - 8;
      c.strokeStyle = p.rule; c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, R, 0, 6.2832); c.stroke();
      [["N", 0], ["E", 90], ["S", 180], ["W", 270]].forEach(([s, a]) => {
        const t = (a * Math.PI) / 180; this.text(s, cx + Math.sin(t) * (R + 13), cy - Math.cos(t) * (R + 13) + 4, { align: "center", weight: 650 });
      });
      const t = (yawDeg * Math.PI) / 180;
      c.save(); c.translate(cx, cy); c.rotate(t);
      // head seen from above, with the headset in front
      c.fillStyle = p.dark ? "#c9d1da" : "#d5dbe2"; c.beginPath(); c.ellipse(0, 0, R * 0.26, R * 0.3, 0, 0, 6.2832); c.fill();
      c.fillStyle = p.dark ? "#e8edf2" : "#ffffff"; c.strokeStyle = p.rule; c.lineWidth = 1;
      c.beginPath(); c.roundRect(-R * 0.24, -R * 0.42, R * 0.48, R * 0.16, 5); c.fill(); c.stroke();
      c.strokeStyle = p.predict; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -R * 0.44); c.lineTo(0, -R * 0.86); c.stroke();
      c.fillStyle = p.predict; c.beginPath(); c.moveTo(0, -R * 0.95); c.lineTo(-7, -R * 0.82); c.lineTo(7, -R * 0.82); c.fill();
      c.restore();
      this.text(`facing ${Math.round(yawDeg)}°`, cx, H - 14, { align: "center", weight: 650, color: p.ink });
    }
    // raw quaternions: original faded, turned solid
    const Yq = (v) => rawT + (1 - (v + 1) / 2) * (rawB - rawT), Xq = (i) => x1 + (i / 99) * pw;
    this.text("Raw quaternions (w, x, y, z)", x1, 26, { weight: 650, color: p.ink, size: 14 });
    [-1, 0, 1].forEach((v) => { this.hline(x1, x1 + pw, Yq(v)); this.text(String(v), x1 - 6, Yq(v) + 4, { align: "right", size: 11.5 }); });
    const cols = QCOL(p);
    for (let k = 0; k < 4; k++) {
      this.line(A.map((q, i) => [Xq(i), Yq(q[k])]), alpha(cols[k], 0.22), 1.6, [4, 4]);
      this.line(B.map((q, i) => [Xq(i), Yq(q[k])]), cols[k], 2.3);
    }
    this.text(`largest change: ${dQ.toFixed(2)}`, x1 + pw, small ? rawB + 16 : H - 10, { align: "right", weight: 650, color: dQ > 0.05 ? p.predict : p.muted });
    // features: identical
    const Lf = fBase.length / 10, rows = GROUPS.length, rh = (featB - featT - 8 * (rows - 1)) / rows;
    this.text("Heading-invariant features", x2, small ? featT - 8 : 26, { weight: 650, color: p.ink, size: 14 });
    GROUPS.forEach((g, gi) => {
      const y0 = featT + gi * (rh + 8);
      let lo = Infinity, hi = -Infinity;
      for (let s = 0; s < Lf; s++) for (const i of g.idx) { lo = Math.min(lo, fBase[s * 10 + i]); hi = Math.max(hi, fBase[s * 10 + i]); }
      const span = Math.max(hi - lo, 0.15), mid = (hi + lo) / 2; lo = mid - span * 0.6; hi = mid + span * 0.6;
      c.fillStyle = alpha(p[g.key], 0.08); c.fillRect(x2, y0, pw, rh);
      this.text(g.short, x2 + 8, y0 + 15, { weight: 700, color: p[g.key] });
      g.idx.forEach((i, j) => {
        const pts = (F) => Array.from({ length: Lf }, (_, s) => [x2 + 28 + (s / (Lf - 1)) * (pw - 36), y0 + 4 + (1 - (F[s * 10 + i] - lo) / (hi - lo)) * (rh - 8)]);
        this.line(pts(fTurn), alpha(p[g.key], 1 - j * 0.25), 2);
      });
    });
    this.text(dF < 1e-9 ? "largest change: 0 (rounding only)" : `largest change: ${dF.toFixed(4)}`, x2 + pw, H - 10, { align: "right", weight: 650, color: p.ink });
    done();
    if (caption) caption.textContent = `Facing ${Math.round(yawDeg)}°: the raw quaternions change by up to ${dQ.toFixed(2)}, the features ${dF < 1e-9 ? "not at all, apart from floating-point rounding" : `by at most ${dF.toFixed(4)}`}. Dashed lines are the same motion facing 0°.`;
  }
}

// 3 ─ features → patches → tokens
export class TokensFig extends Fig {
  draw(st) {
    const c = this.begin(), p = this.p, W = this.W, H = this.H, r = st.result;
    const F = r.normFeatures, L = F.length / 10, T = r.tokens;
    const P = this.prog(2800), a = seg(P, 0, 0.35), pb = seg(P, 0.3, 0.45), b = seg(P, 0.4, 0.65), cph = seg(P, 0.55, 1);
    const x0 = this.small ? 34 : 120, x1 = W - 20, colW = (x1 - x0) / L;
    const topY = 34, rowH = this.small ? 7 : 11, stripH = rowH * 10;
    this.text("Ten features for each of the 99 steps", x0, 22, { weight: 650, color: p.ink, size: 14 });
    // feature strip: group colour, intensity by |normalised value|
    GROUPS.forEach((g) => g.idx.forEach((i) => {
      for (let s = 0; s < Math.ceil(L * a); s++) {
        const v = Math.min(1, Math.abs(F[s * 10 + i]) / 2.2);
        c.fillStyle = alpha(p[g.key], 0.08 + 0.92 * v);
        c.fillRect(x0 + s * colW, topY + i * rowH, Math.max(1, colW - 0.6), rowH - 1);
      }
      if (!this.small) this.text(g.short, x0 - 10, topY + (g.idx[0] + g.idx.length / 2) * rowH + 4, { align: "right", weight: 650, color: p[g.key] });
    }));
    // patches
    const py = topY + stripH + 10, start = L - 19 * 5;
    c.fillStyle = alpha(p.muted, 0.18); c.fillRect(x0, topY - 2, start * colW, stripH + 4);
    for (let j = 0; j < Math.ceil(19 * pb); j++) {
      const a = x0 + (start + j * 5) * colW + 1, b = x0 + (start + j * 5 + 5) * colW - 1;
      this.line([[a, py], [a, py + 6], [b, py + 6], [b, py]], p.muted, 1.2);
    }
    if (!this.small) this.text("4 oldest steps: outside the last full patch", x0, py + 22, { size: 12 });
    // tokens
    const ty = py + (this.small ? 60 : 74), th = H - ty - 30, gapR = 18;
    const tw = (x1 - x0 - gapR) / 20;
    let m = 0; for (let i = 0; i < T.length; i++) m = Math.max(m, Math.abs(T[i]));
    // connectors from each patch to its token
    for (let j = 0; j < Math.ceil(20 * b); j++) {
      const tx = x0 + j * tw + (j === 19 ? gapR : 0) + tw / 2;
      const sx = j === 19 ? x0 + (L - 0.5) * colW : x0 + (start + j * 5 + 2.5) * colW;
      const sy = j === 19 ? topY + stripH + 2 : py + 6;
      c.strokeStyle = alpha(j === 19 ? p.cv : p.muted, j === 19 ? 0.9 : 0.4); c.lineWidth = j === 19 ? 1.8 : 1;
      c.beginPath(); c.moveTo(sx, sy); c.bezierCurveTo(sx, (sy + ty) / 2, tx, (sy + ty) / 2, tx, ty - 4); c.stroke();
    }
    const ch = th / 64;
    for (let j = 0; j < Math.ceil(20 * cph); j++) {
      const x = x0 + j * tw + (j === 19 ? gapR : 0);
      c.globalAlpha = clamp01(20 * cph - j);
      for (let k = 0; k < 64; k++) {
        const v = Math.max(-1, Math.min(1, T[j * 64 + k] / m)), a = Math.pow(Math.abs(v), 0.7);
        c.fillStyle = v >= 0 ? alpha(p.tokenPos, a) : alpha(p.tokenNeg, a);
        c.fillRect(x + 1, ty + k * ch, tw - 3, ch + 0.25);
      }
      c.strokeStyle = j === 19 ? p.cv : alpha(p.muted, 0.35); c.lineWidth = j === 19 ? 2 : 1;
      c.strokeRect(x + 0.5, ty - 0.5, tw - 2, th + 1);
      c.globalAlpha = 1;
    }
    this.text(this.small ? "19 tokens" : "19 motion tokens, 64 numbers each", x0, H - 10, { weight: 650, color: p.ink });
    this.text("readout", x1, H - 10, { weight: 700, color: p.cv, align: "right" });
    if (!this.small) {
      this.text("Patches", x0 - 10, py + 10, { align: "right", size: 12, weight: 650 });
      this.text("Tokens", x0 - 10, ty + th / 2, { align: "right", weight: 650, color: p.ink });
    }
  }
}

// 4 ─ attention arcs from the readout token, one row per block
export class AttentionFig extends Fig {
  draw(st, head, caption) {
    const c = this.begin(), p = this.p, W = this.W, H = this.H, A = st.result.attention;
    const x0 = this.small ? 18 : 110, x1 = W - (this.small ? 30 : 60), rowH = (H - 40) / 3;
    const xs = (j) => x0 + (j / 19) * (x1 - x0);
    let newest = 0;
    const P = this.prog(2400);
    for (let b = 0; b < 3; b++) {
      const rp = seg(P, b * 0.15, b * 0.15 + 0.7);
      const att = head === "all" ? A[b][0].map((_, j) => (A[b][0][j] + A[b][1][j] + A[b][2][j] + A[b][3][j]) / 4) : A[b][+head];
      const y = 18 + rowH * (b + 1) - 30, maxH = rowH - 46;
      if (!this.small) this.text(`Block ${b + 1}`, 14, y + 4, { weight: 700, color: p.ink, size: 14 });
      else this.text(`Block ${b + 1}`, x0, y - maxH + 4, { weight: 700, color: p.ink, size: 13 });
      this.line([[x0, y], [x1, y]], p.rule, 1.5);
      const mx = Math.max(...att.slice(0, 19), 0.05);
      for (let j = 0; j < 19; j++) {
        if (j < 19 * (1 - rp)) { this.dot(xs(j), y, 2.5, alpha(p.muted, 0.4)); continue; }
        const w = att[j], x = xs(j), h = Math.min(maxH, 18 + (x1 - x) * 0.32);
        const k = w / mx;
        c.strokeStyle = alpha(j >= 16 ? p.predict : p.cv, 0.15 + 0.85 * k);
        c.lineWidth = 0.6 + 11 * w;
        c.beginPath(); c.moveTo(x1, y); c.bezierCurveTo(x1, y - h, x, y - h, x, y); c.stroke();
        this.dot(x, y, 3 + 5 * Math.sqrt(w), j >= 16 ? p.predict : alpha(p.cv, 0.9));
      }
      // self-attention of the readout
      this.dot(x1, y, 5, p.ink);
      c.strokeStyle = alpha(p.ink, 0.5); c.lineWidth = 0.6 + 11 * att[19];
      c.beginPath(); c.arc(x1, y - 12, 9, 0, 6.2832); c.stroke();
      if (b === 2) newest = att.slice(16, 19).reduce((s, v) => s + v, 0);
      if (b === 2 || this.small === false) {
        this.text("−950 ms", x0, y + 18, { align: "center", size: 11.5 });
        this.text("−500 ms", xs(9), y + 18, { align: "center", size: 11.5 });
        this.text("−50 ms", xs(18), y + 18, { align: "center", size: 11.5 });
        this.text("readout", x1 + (this.small ? 0 : 6), y + 18, { align: this.small ? "right" : "left", size: 11.5, weight: 650, color: p.ink });
      }
    }
    if (caption) caption.textContent = `Attention of the readout token in each block${head === "all" ? ", averaged over the four heads" : `, head ${+head + 1}`}. Thicker arcs carry more weight; red marks the newest 150 ms, which receives ${(newest * 100).toFixed(0)}% of block 3's attention right now. The loop on the right is the readout attending to itself.`;
  }
}

// 5a ─ velocity prior vs corrected forecast, in view angles
export class ForecastFig extends Fig {
  draw(st, caption) {
    const c = this.begin(), p = this.p, W = this.W, H = this.H, r = st.result;
    const past = st.context.slice(-60), now = past[past.length - 1];
    const [y0, p0] = viewAngles(now);
    const rel = (q) => { const [y, pp] = viewAngles(q); return [y - y0, pp - p0]; };
    const pts = [...past.map(rel), ...r.forecast.map(rel), ...r.priorPoses.map(rel), ...(st.truth || []).map(rel)];
    let span = 5; for (const [a, b] of pts) span = Math.max(span, Math.abs(a) * 2.4, Math.abs(b) * 2.4 * (W / H));
    const sc = (W - 40) / span, cx = W / 2, cy = H / 2 + 14, P = ([a, b]) => [cx + a * sc, cy - b * sc];
    const rv = this.prog(1500);
    c.save(); c.beginPath(); c.arc(cx, cy, Math.max(1, Math.hypot(W, H) * rv), 0, 6.2832); c.clip();
    const step = span > 40 ? 10 : span > 16 ? 5 : span > 7 ? 2 : 1;
    for (let g = -Math.ceil(span / step) * step; g <= span; g += step) {
      const x = cx + g * sc, y = cy - g * sc;
      if (x > 8 && x < W - 8) this.line([[x, 56], [x, H - 30]], p.grid, 1);
      if (y > 56 && y < H - 30) this.line([[8, y], [W - 8, y]], p.grid, 1);
    }
    this.line(past.map(rel).map(P), p.past, 3);
    (st.truth || []).forEach((q, i) => { if (i % 2) { const [x, y] = P(rel(q)); this.dot(x, y, 3, p.ink); } });
    this.line([now, ...r.priorPoses].map(rel).map(P), p.prior, 3, [7, 6]);
    this.line([now, ...r.forecast].map(rel).map(P), p.predict, 4.2);
    const e = P(rel(r.forecast[19])), ep = P(rel(r.priorPoses[19]));
    // the correction as an arrow from prior end to forecast end
    c.strokeStyle = alpha(p.predict, 0.5); c.lineWidth = 1.5; c.setLineDash([2, 3]);
    c.beginPath(); c.moveTo(ep[0], ep[1]); c.lineTo(e[0], e[1]); c.stroke(); c.setLineDash([]);
    this.dot(ep[0], ep[1], 5.5, p.prior); this.dot(e[0], e[1], 7, p.predict);
    const [nx, ny] = P([0, 0]); this.dot(nx, ny, 5, p.ink);
    const leg = [[p.past, "last 0.6 s"], [p.prior, "velocity prior alone"], [p.predict, "prior + learned correction"], [p.ink, "what really happens"]];
    leg.forEach(([col, t], i) => {
      const x = 16 + (this.small ? (i % 2) * (W / 2 - 8) : i * Math.min(190, (W - 30) / 4)), y = this.small ? 18 + Math.floor(i / 2) * 18 : 24;
      c.fillStyle = col; c.fillRect(x, y - 5, 16, 4); this.text(t, x + 22, y, { color: p.ink, size: 12.5, weight: 600 });
    });
    this.text(`grid: ${step}° of yaw and pitch`, 16, H - 10, { size: 12 });
    c.restore();
    if (caption && st.truth && st.truth.length === 20) {
      const a = angleDeg(r.priorPoses[19], st.truth[19]), b = angleDeg(r.forecast[19], st.truth[19]);
      caption.textContent = `Where the head points, around its current direction. At 200 ms the velocity prior alone is ${a.toFixed(1)}° off; with the learned correction, ${b.toFixed(1)}°.`;
    }
  }
}

// 5b ─ the 20 learned gains against constant velocity (static)
export class GainsFig extends Fig {
  draw(gains) {
    const c = this.begin(), p = this.p, W = this.W, H = this.H;
    const L = 52, R = 18, T = 40, B = 48;
    const X = (h) => L + ((h - 1) / 19) * (W - L - R), Y = (g) => T + (1 - g / 0.2) * (H - T - B);
    [0, 0.05, 0.1, 0.15, 0.2].forEach((g) => { this.hline(L, W - R, Y(g)); this.text(`${g.toFixed(2)} s`, L - 8, Y(g) + 4, { align: "right", size: 11.5 }); });
    [1, 5, 10, 15, 20].forEach((h) => this.text(`${h * 10}`, X(h), H - B + 20, { align: "center", size: 11.5 }));
    this.text("Horizon (ms)", (L + W - R) / 2, H - 10, { align: "center", size: 12.5 });
    this.text("Gain on the latest angular velocity", L, 22, { weight: 650, color: p.ink, size: 13.5 });
    const P = this.prog(2000), n = Math.max(1, Math.round(20 * seg(P, 0.15, 1)));
    const cvEnd = 1 + 19 * seg(P, 0, 0.6);
    this.line([[X(1), Y(0.01)], [X(cvEnd), Y(0.01 * cvEnd)]], p.cv, 2.2, [7, 6]);
    this.text("constant velocity", X(14), Y(0.14) - 10, { color: p.cv, weight: 650, align: "right", size: 12.5 });
    const pts = gains.slice(0, n).map((g, i) => [X(i + 1), Y(g)]);
    c.fillStyle = alpha(p.predict, 0.12);
    c.beginPath(); c.moveTo(X(1), Y(0)); pts.forEach((q) => c.lineTo(q[0], q[1])); c.lineTo(X(n), Y(0)); c.closePath(); c.fill();
    this.line(pts, p.predict, 3);
    pts.forEach(([x, y]) => this.dot(x, y, 3.2, p.predict));
    const top = Math.max(...gains);
    if (n < 20) return;
    this.text(`learned: levels off at ${top.toFixed(3)} s`, X(20), Y(top) - 12, { color: p.predict, weight: 700, align: "right", size: 12.5 });
  }
}
