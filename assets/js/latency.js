// "Every frame arrives late": the view through a headset. Rings are fixed in the world (drawn at the true
// pose); dots are where the headset drew them, using the pose it had or predicted `latency` ms earlier.
import { qconj, constantVelocity, angleDeg } from "./model.js";
import { rotate, SyntheticHead, Stream } from "./motion.js";

const RING_DIRS = [];
for (let yaw = -180; yaw < 180; yaw += 20) {
  for (let pitch = -40; pitch <= 40; pitch += 20) {
    const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
    RING_DIRS.push([Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)]);
  }
}

export class LatencyView {
  constructor(canvas, readout, model, bars) {
    this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.readout = readout; this.model = model; this.bars = bars;
    this.stream = new Stream(new SyntheticHead(21), 0, 800);
    this.total = 0;                                // absolute index of the newest sample
    this.history = [];                             // { at, hpf[20], cv[20] } forecasts made at sample `at`
    this.latency = 100; this.mode = "hpf";
    this.err = { none: [], cv: [], hpf: [] };
    this.lastReadout = 0;
    this.resize();
  }
  setLatency(ms) { this.latency = ms; this.err = { none: [], cv: [], hpf: [] }; }
  setMode(m) { this.mode = m; }

  resize() {
    const r = this.canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.dpr = dpr;
  }

  step(dt, t) {
    const n = this.stream.advance(dt);
    this.total += n;
    if (!n) return;
    const ctxQ = this.stream.context(400);
    const out = this.model.predict(ctxQ);
    this.history.push({ at: this.total, hpf: out.forecast, cv: constantVelocity(ctxQ) });
    while (this.history.length && this.history[0].at < this.total - 30) this.history.shift();

    // estimates for "now" made `lag` samples ago by each predictor
    const lag = Math.round(this.latency / 10);
    const now = this.stream.buf[this.stream.buf.length - 1];
    const est = { none: now, cv: now, hpf: now };
    if (lag > 0) {
      const old = this.stream.buf[this.stream.buf.length - 1 - lag];
      // the newest forecast that was made at least `lag` samples ago
      let f = null;
      for (let i = this.history.length - 1; i >= 0; i--) {
        if (this.total - this.history[i].at >= lag) { f = this.history[i]; break; }
      }
      est.none = old;
      if (f) { const h = Math.min(20, this.total - f.at) - 1; est.cv = f.cv[h]; est.hpf = f.hpf[h]; }
    }
    for (const k of ["none", "cv", "hpf"]) {
      this.err[k].push(angleDeg(est[k], now));
      if (this.err[k].length > 600) this.err[k].shift();
    }
    this.draw(now, est[this.mode]);
    if (t - this.lastReadout > 250) { this.lastReadout = t; this.updateReadout(); }
  }

  draw(truth, shown) {
    const c = this.ctx, W = this.canvas.width, H = this.canvas.height;
    c.clearRect(0, 0, W, H);
    const f = W / 2 / Math.tan((50 * Math.PI) / 180);          // 100° horizontal field of view
    const proj = (q, d) => {
      const v = rotate(qconj(q), d);
      if (v[2] < 0.15) return null;
      return [W / 2 + (f * v[0]) / v[2], H / 2 - (f * v[1]) / v[2]];
    };
    // faint world grid at the true pose
    c.lineWidth = 1 * this.dpr; c.strokeStyle = "rgba(170, 195, 220, 0.10)";
    for (let yaw = -180; yaw < 180; yaw += 10) {
      c.beginPath(); let started = false;
      for (let p = -60; p <= 60; p += 4) {
        const y = (yaw * Math.PI) / 180, pp = (p * Math.PI) / 180;
        const s = proj(truth, [Math.sin(y) * Math.cos(pp), Math.sin(pp), Math.cos(y) * Math.cos(pp)]);
        if (!s) { started = false; continue; }
        started ? c.lineTo(s[0], s[1]) : c.moveTo(s[0], s[1]); started = true;
      }
      c.stroke();
    }
    const r = Math.max(12, Math.min(22, W / this.dpr / 60)) * this.dpr;
    for (const d of RING_DIRS) {
      const a = proj(truth, d);
      if (!a) continue;
      const b = proj(shown, d);
      if (b) {
        c.strokeStyle = "rgba(255, 138, 128, 0.45)"; c.lineWidth = 1.5 * this.dpr;
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      }
      c.strokeStyle = "rgba(235, 242, 248, 0.85)"; c.lineWidth = 2 * this.dpr;
      c.beginPath(); c.arc(a[0], a[1], r, 0, Math.PI * 2); c.stroke();
      if (b) { c.fillStyle = "#ff6b5f"; c.beginPath(); c.arc(b[0], b[1], 5.5 * this.dpr, 0, Math.PI * 2); c.fill(); }
    }
    // reticle
    c.strokeStyle = "rgba(255,255,255,0.35)"; c.lineWidth = 1.2 * this.dpr;
    c.beginPath(); c.moveTo(W / 2 - 9 * this.dpr, H / 2); c.lineTo(W / 2 + 9 * this.dpr, H / 2);
    c.moveTo(W / 2, H / 2 - 9 * this.dpr); c.lineTo(W / 2, H / 2 + 9 * this.dpr); c.stroke();
  }

  updateReadout() {
    const m = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
    const names = { none: "No prediction", cv: "Constant velocity", hpf: "HeadPoseFormer" };
    const sel = this.err[this.mode];
    const cur = sel.length ? sel[sel.length - 1] : 0;
    this.readout.innerHTML = this.latency === 0
      ? "No latency: the dots sit inside the rings."
      : `${names[this.mode]}: off by <b>${cur.toFixed(1)}°</b> now, <b>${m(sel).toFixed(1)}°</b> on average`;
    this.means = { none: m(this.err.none), cv: m(this.err.cv), hpf: m(this.err.hpf) };
    if (this.bars) {
      const top = Math.max(this.means.none, this.means.cv, this.means.hpf, 0.5);
      this.bars.innerHTML = `<div class="head">Average misalignment, last 6 s</div>` + ["none", "cv", "hpf"].map((k) =>
        `<div class="row${k === this.mode ? " is-sel" : ""}"><span>${names[k]}</span><span class="bar"><i style="width:${(100 * this.means[k] / top).toFixed(1)}%"></i></span><span class="val">${this.means[k].toFixed(1)}°</span></div>`).join("");
    }
  }
}
