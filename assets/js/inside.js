// "Inside the forecast": draws the model's own intermediate values for the motion in the hero, one view per step.
import { angleDeg } from "./model.js";
import { viewAngles } from "./motion.js";

const INK = "#14212d", MUTED = "#566676", RULE = "#d0d8e0", PAPER = "#edf0f4";
const RED = "#d64541", BLUE = "#3b75af", PAST = "#97a5b3", PRIOR = "#d9a12b";
const GROUPS = [
  { name: "Angular velocity ω", idx: [0, 1, 2], color: ["#e9b949", "#c9962a", "#f3d68e"] },
  { name: "Tilt (world up seen from the head)", idx: [3, 4, 5], color: ["#ee8e6b", "#c96845", "#f6b9a0"] },
  { name: "Speed |ω|", idx: [6], color: ["#3fb0be"] },
  { name: "Angular acceleration Δω", idx: [7, 8, 9], color: ["#9a7fd1", "#7356b5", "#c4b4e8"] },
];
const font = (px, w = 500) => `${w} ${px}px "Bricolage Grotesque", system-ui, sans-serif`;

export class InsideView {
  constructor(canvas, caption) {
    this.canvas = canvas; this.c = canvas.getContext("2d"); this.caption = caption;
    this.step = 0; this.prevStep = 0; this.switchAt = 0;
    this.resize();
  }
  setStep(s) { if (s !== this.step) { this.prevStep = this.step; this.step = s; this.switchAt = performance.now(); } }
  resize() {
    const r = this.canvas.getBoundingClientRect(); this.dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.round(r.width * this.dpr); this.canvas.height = Math.round(r.height * this.dpr);
    this.W = r.width; this.H = r.height;
  }

  draw(state) {
    if (!state || !state.result) return;
    const c = this.c;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    const k = Math.min(1, (performance.now() - this.switchAt) / 260);
    if (k < 1) { c.globalAlpha = 1 - k; this.drawStep(this.prevStep, state, false); }
    c.globalAlpha = k; this.drawStep(this.step, state, true); c.globalAlpha = 1;
  }

  drawStep(s, st, setCaption) {
    const fn = [this.context, this.features, this.tokens, this.attention, this.forecast][s];
    const cap = fn.call(this, st);
    if (setCaption && cap !== this._cap) { this._cap = cap; this.caption.textContent = cap; }
  }

  frame(x0, y0, x1, y1) { return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; }

  // 1. the last 4 s of quaternion components, last second shaded
  context(st) {
    const c = this.c, q = st.context, n = q.length, W = this.W, H = this.H;
    const f = this.frame(46, 34, W - 16, H - 40);
    const xs = (i) => f.x0 + (i / (n - 1)) * f.w, ys = (v) => f.y0 + (1 - (v + 1) / 2) * f.h;
    c.fillStyle = "rgba(214, 69, 65, 0.07)"; c.fillRect(xs(n - 100), f.y0, xs(n - 1) - xs(n - 100), f.h);
    c.strokeStyle = RED; c.lineWidth = 1; c.setLineDash([3, 3]);
    c.beginPath(); c.moveTo(xs(n - 100), f.y0); c.lineTo(xs(n - 100), f.y1); c.stroke(); c.setLineDash([]);
    this.axes(f, ["-4 s", "-3 s", "-2 s", "-1 s", "now"], [-1, 0, 1], (v) => ys(v));
    const cols = [INK, BLUE, "#e0a92e", "#8a6cc9"], names = ["w", "x", "y", "z"];
    for (let k = 0; k < 4; k++) {
      c.strokeStyle = cols[k]; c.lineWidth = 1.8; c.beginPath();
      for (let i = 0; i < n; i++) { const p = [xs(i), ys(q[i][k])]; i ? c.lineTo(...p) : c.moveTo(...p); }
      c.stroke();
      c.fillStyle = cols[k]; c.font = font(13, 650); c.fillText(names[k], f.x1 - 10, ys(q[n - 1][k]) - 6);
    }
    c.fillStyle = RED; c.font = font(13, 600); c.textAlign = "right";
    c.fillText("the model reads this second", f.x1, f.y0 - 10); c.textAlign = "left";
    return "Quaternion components (w, x, y, z) for the last four seconds. Only the shaded second goes into the model.";
  }

  // 2. the ten features for the 99 steps, in four small panels
  features(st) {
    const c = this.c, F = st.result.features, L = F.length / 10, W = this.W, H = this.H;
    const top = 26, gap = 14, ph = (H - top - 30 - gap * 3) / 4, x0 = 16, x1 = W - 16;
    GROUPS.forEach((g, gi) => {
      const y0 = top + gi * (ph + gap);
      let lo = Infinity, hi = -Infinity;
      for (let s = 0; s < L; s++) for (const i of g.idx) { lo = Math.min(lo, F[s * 10 + i]); hi = Math.max(hi, F[s * 10 + i]); }
      const span = Math.max(hi - lo, g.idx.length === 3 && gi === 1 ? 0.2 : 0.5), mid = (hi + lo) / 2;
      lo = mid - span / 2 * 1.15; hi = mid + span / 2 * 1.15;
      c.fillStyle = "#ffffff"; c.strokeStyle = RULE; c.lineWidth = 1;
      roundRect(c, x0, y0, x1 - x0, ph, 8); c.fill(); c.stroke();
      c.fillStyle = MUTED; c.font = font(12.5, 600); c.fillText(g.name, x0 + 10, y0 + 16);
      g.idx.forEach((i, j) => {
        c.strokeStyle = g.color[j]; c.lineWidth = 1.8; c.beginPath();
        for (let s = 0; s < L; s++) {
          const x = x0 + 8 + (s / (L - 1)) * (x1 - x0 - 16), y = y0 + 22 + (1 - (F[s * 10 + i] - lo) / (hi - lo)) * (ph - 28);
          s ? c.lineTo(x, y) : c.moveTo(x, y);
        }
        c.stroke();
      });
    });
    c.fillStyle = MUTED; c.font = font(12.5); c.fillText("99 steps, 10 ms apart: oldest on the left, newest on the right", 16, H - 10);
    return "The ten features per step. None of them changes when the user turns to face a different direction.";
  }

  // 3. 19 motion tokens + readout, 64 numbers each, as a heat map
  tokens(st) {
    const c = this.c, T = st.result.tokens, W = this.W, H = this.H, n = 20, d = 64;
    let m = 0; for (let i = 0; i < T.length; i++) m = Math.max(m, Math.abs(T[i]));
    const x0 = 40, top = 40, gapR = 12, cw = (W - x0 - 20 - gapR) / n, ch = (H - top - 46) / d;
    for (let j = 0; j < n; j++) {
      const x = x0 + j * cw + (j === n - 1 ? gapR : 0);
      for (let r = 0; r < d; r++) {
        const v = T[j * d + r] / m;
        c.fillStyle = diverging(v);
        c.fillRect(x + 0.5, top + r * ch, cw - 1.5, ch + 0.2);
      }
    }
    // brackets
    c.strokeStyle = INK; c.lineWidth = 1.2;
    const xr = x0 + (n - 1) * cw + gapR;
    c.strokeRect(xr - 0.5, top - 1, cw, d * ch + 2);
    c.fillStyle = INK; c.font = font(12.5, 600);
    c.fillText("19 motion tokens, 50 ms each", x0, top - 12);
    c.textAlign = "right"; c.fillText("readout", xr + cw, top - 12); c.textAlign = "left";
    c.fillStyle = MUTED; c.font = font(12.5);
    c.fillText("−950 ms", x0, H - 22); c.textAlign = "right"; c.fillText("newest step", xr + cw, H - 22); c.textAlign = "left";
    c.save(); c.translate(22, top + (d * ch) / 2); c.rotate(-Math.PI / 2); c.textAlign = "center";
    c.fillText("64 numbers per token", 0, 0); c.restore();
    return "Each column is one token. Amber is positive, blue negative. The readout token on the right is built from the newest step.";
  }

  // 4. where the readout token looks: 3 blocks × 4 heads
  attention(st) {
    const c = this.c, A = st.result.attention, W = this.W, H = this.H;
    const x0 = 64, top = 30, rowH = (H - top - 40) / 3, colW = (W - x0 - 16) / 4;
    for (let b = 0; b < 3; b++) {
      const y0 = top + b * rowH;
      c.fillStyle = INK; c.font = font(13, 650); c.fillText(`Block ${b + 1}`, 8, y0 + rowH / 2);
      for (let h = 0; h < 4; h++) {
        const a = A[b][h], bx = x0 + h * colW + 6, bw = colW - 14, bh = rowH - 34;
        const mx = Math.max(...a, 0.25);
        if (b === 0) { c.fillStyle = MUTED; c.font = font(12, 600); c.fillText(`Head ${h + 1}`, bx, top - 10); }
        c.strokeStyle = RULE; c.lineWidth = 1; c.beginPath(); c.moveTo(bx, y0 + bh + 4); c.lineTo(bx + bw, y0 + bh + 4); c.stroke();
        const sw = bw / a.length;
        a.forEach((v, j) => {
          const hgt = (v / mx) * bh;
          c.fillStyle = j === a.length - 1 ? BLUE : j >= a.length - 4 ? RED : "#b7c3cf";
          c.fillRect(bx + j * sw + 0.6, y0 + bh + 4 - hgt, sw - 1.4, hgt);
        });
      }
    }
    // share of attention on the newest 150 ms (last three motion tokens) in the last block
    const last = A[2].map((a) => a.slice(16, 19).reduce((s, v) => s + v, 0));
    const share = (100 * last.reduce((s, v) => s + v, 0)) / last.length;
    c.fillStyle = MUTED; c.font = font(12.5);
    c.fillText("bars, left to right: the 19 tokens from −950 ms to now, then the readout itself", x0 - 56, H - 12);
    return `Attention of the readout token. In block 3, ${share.toFixed(0)}% of it goes to the newest 150 ms (red).`;
  }

  // 5. velocity prior vs final forecast, in view angles around the current gaze
  forecast(st) {
    const c = this.c, W = this.W, H = this.H, r = st.result;
    const past = st.context.slice(-60), now = past[past.length - 1];
    const [y0, p0] = viewAngles(now);
    const rel = (q) => { const [y, p] = viewAngles(q); return [y - y0, p - p0]; };
    const pts = [...past.map(rel), ...r.forecast.map(rel), ...r.priorPoses.map(rel), ...(st.truth || []).map(rel)];
    let span = 6; for (const [a, b] of pts) span = Math.max(span, Math.abs(a) * 2.3, Math.abs(b) * 2.3 * (W / H));
    const sc = (W - 40) / span, cx = W / 2, cy = H / 2 + 6;
    const P = ([a, b]) => [cx + a * sc, cy - b * sc];
    // degree grid
    const stepDeg = span > 40 ? 10 : span > 16 ? 5 : 2;
    c.strokeStyle = "#e3e8ee"; c.lineWidth = 1;
    for (let g = -Math.ceil(span); g <= span; g += stepDeg) {
      const x = cx + g * sc, y = cy - g * sc;
      c.beginPath(); c.moveTo(x, 20); c.lineTo(x, H - 26); c.stroke();
      if (y > 20 && y < H - 26) { c.beginPath(); c.moveTo(10, y); c.lineTo(W - 10, y); c.stroke(); }
    }
    const line = (qs, color, w, dash) => {
      c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash || []); c.beginPath();
      [now, ...qs].map(rel).map(P).forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.stroke(); c.setLineDash([]);
    };
    c.strokeStyle = PAST; c.lineWidth = 2.5; c.beginPath();
    past.map(rel).map(P).forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.stroke();
    if (st.truth && st.truth.length) {
      c.fillStyle = INK;
      st.truth.forEach((q, i) => { if (i % 2) { const p = P(rel(q)); c.beginPath(); c.arc(p[0], p[1], 2.4, 0, 7); c.fill(); } });
    }
    line(r.priorPoses, PRIOR, 2.5, [6, 5]);
    line(r.forecast, RED, 3.5);
    const e = P(rel(r.forecast[19])), ep = P(rel(r.priorPoses[19]));
    c.fillStyle = RED; c.beginPath(); c.arc(e[0], e[1], 5.5, 0, 7); c.fill();
    c.fillStyle = PRIOR; c.beginPath(); c.arc(ep[0], ep[1], 4.5, 0, 7); c.fill();
    c.fillStyle = INK; const n0 = P([0, 0]); c.beginPath(); c.arc(n0[0], n0[1], 4, 0, 7); c.fill();
    // legend
    c.font = font(12.5, 600);
    [[PRIOR, "velocity prior alone"], [RED, "prior + learned correction"], [INK, "what really happened"]].forEach(([col, t], i) => {
      c.fillStyle = col; c.fillRect(16, 18 + i * 19, 14, 4); c.fillStyle = INK; c.fillText(t, 36, 24 + i * 19);
    });
    c.fillStyle = MUTED; c.font = font(12.5); c.fillText(`grid: ${stepDeg}° of yaw and pitch`, 16, H - 10);
    if (st.truth && st.truth.length === 20) {
      const ePrior = angleDeg(r.priorPoses[19], st.truth[19]), eFinal = angleDeg(r.forecast[19], st.truth[19]);
      return `At 200 ms the velocity prior alone is ${ePrior.toFixed(1)}° off; with the correction, ${eFinal.toFixed(1)}°.`;
    }
    return "The dashed path is the velocity prior; the red path adds the learned correction.";
  }

  axes(f, xl, yv, ys) {
    const c = this.c;
    c.strokeStyle = "#e3e8ee"; c.lineWidth = 1; c.fillStyle = MUTED; c.font = font(12);
    yv.forEach((v) => { const y = ys(v); c.beginPath(); c.moveTo(f.x0, y); c.lineTo(f.x1, y); c.stroke(); c.textAlign = "right"; c.fillText(String(v), f.x0 - 8, y + 4); });
    c.textAlign = "center";
    xl.forEach((t, i) => c.fillText(t, f.x0 + (i / (xl.length - 1)) * f.w, f.y1 + 20));
    c.textAlign = "left";
  }
}

function diverging(v) {
  v = Math.max(-1, Math.min(1, v));
  const a = Math.pow(Math.abs(v), 0.7);
  const to = v >= 0 ? [233, 185, 73] : [59, 117, 175];
  const from = [247, 249, 251];
  const m = from.map((f, i) => Math.round(f + (to[i] - f) * a));
  return `rgb(${m[0]},${m[1]},${m[2]})`;
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
export { PAPER };
