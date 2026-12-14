import { loadModel, constantVelocity, angleDeg } from "./model.js";
import { SyntheticHead, PointerHead, Stream } from "./motion.js";
import { LatencyView } from "./latency.js";
import { InsideView } from "./inside.js";
import { scatter, horizon, regime, table } from "./charts.js";

const $ = (s) => document.querySelector(s);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ── visibility of each live section, so only what is on screen uses the CPU ──
const visible = new Map();
const io = new IntersectionObserver((es) => es.forEach((e) => visible.set(e.target.id, e.isIntersecting)), { rootMargin: "80px" });
["top", "latency", "model"].forEach((id) => io.observe(document.getElementById(id)));
const isVis = (id) => visible.get(id) !== false;

// ── navigation ──
const nav = $("#nav");
addEventListener("scroll", () => nav.classList.toggle("is-scrolled", scrollY > 10), { passive: true });

// ── static parts first: charts, table, dots, copy button ──
let xMeasure = "ms";
const scatterHost = $("#chart-scatter");
scatter(scatterHost, xMeasure);
horizon($("#chart-horizon"));
regime($("#chart-regime"));
table($("#results-table"));
segmented(document.querySelector("[data-x]").parentElement, "x", (v) => { xMeasure = v; scatter(scatterHost, v); });

$("#copy-bib").addEventListener("click", async (e) => {
  const text = $("#bibtex").innerText;
  try { await navigator.clipboard.writeText(text); e.target.textContent = "Copied"; }
  catch { const r = document.createRange(); r.selectNodeContents($("#bibtex")); getSelection().removeAllRanges(); getSelection().addRange(r); e.target.textContent = "Selected, press Ctrl+C"; }
  setTimeout(() => (e.target.textContent = "Copy BibTeX"), 1800);
});

drawDots($("#dots-canvas"));
let chartW = innerWidth;
addEventListener("resize", () => {
  if (Math.abs(innerWidth - chartW) < 40) return;
  chartW = innerWidth; scatter(scatterHost, xMeasure); horizon($("#chart-horizon")); regime($("#chart-regime"));
});

function segmented(group, attr, onChange) {
  group.querySelectorAll(`[data-${attr}]`).forEach((b) => b.addEventListener("click", () => {
    group.querySelectorAll(`[data-${attr}]`).forEach((o) => { o.classList.toggle("is-on", o === b); o.setAttribute("aria-pressed", o === b); });
    onChange(b.dataset[attr]);
  }));
}

// ── live parts: need the model ──
(async function live() {
  let model;
  try { model = await loadModel(); }
  catch (err) { $("#hero-timing").textContent = "The model could not be loaded, so the live demos are paused."; console.error(err); return; }

  let HeroScene;
  try { ({ HeroScene } = await import("./hero.js")); } catch (err) { console.error(err); }
  const stage = $(".hero-stage");
  let hero = null;
  try { hero = HeroScene ? new HeroScene($("#hero-canvas")) : null; }
  catch (err) { console.error(err); }
  if (!hero) { stage.classList.add("no-webgl"); $("#hero-timing").textContent = "3D view unavailable in this browser; the other demos still run."; }

  // motion sources for the hero
  const synth = new Stream(new SyntheticHead(7), 20);
  const pointerHead = new PointerHead();
  const steer = new Stream(pointerHead, 0);
  let source = "synthetic";
  const hint = $("#steer-hint");
  segmented($(".stage-top .seg"), "source", (v) => {
    source = v; stage.classList.toggle("is-steering", v === "pointer"); hint.hidden = v !== "pointer";
    document.querySelector(".lg-truth").hidden = v === "pointer";
    errs.reset();
  });
  $("#hero-cv").addEventListener("change", (e) => { if (hero) hero.showCV = e.target.checked; document.querySelector(".lg-cv").style.opacity = e.target.checked ? 1 : 0.35; });
  const aim = (e) => {
    if (source !== "pointer") return;
    const r = $("#hero-canvas").getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    pointerHead.setTarget((u - 0.5) * 2 * 1.05, (0.5 - v) * 2 * 0.5);
  };
  $("#hero-canvas").addEventListener("pointermove", aim);
  $("#hero-canvas").addEventListener("pointerdown", aim);

  // rolling error at 200 ms: each forecast is checked against the sample that arrives 20 steps later
  const errs = {
    pending: [], hpf: [], cv: [], count: 0,
    reset() { this.pending = []; this.hpf = []; this.cv = []; },
    push(at, h, c) { this.pending.push({ at, h, c }); },
    resolve(stream, total) {
      while (this.pending.length && this.pending[0].at <= total) {
        const p = this.pending.shift(), idx = stream.buf.length - 1 - (total - p.at);
        if (idx < 0) continue;
        const truth = stream.buf[idx];
        this.hpf.push(angleDeg(p.h, truth)); this.cv.push(angleDeg(p.c, truth));
        if (this.hpf.length > 400) { this.hpf.shift(); this.cv.shift(); }
      }
    },
  };
  const totals = { synthetic: 0, pointer: 0 };
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

  const latency = new LatencyView($("#latency-canvas"), $("#latency-readout"), model);
  const range = $("#latency-range"), out = $("#latency-value");
  range.addEventListener("input", () => { out.textContent = `${range.value} ms`; latency.setLatency(+range.value); });
  segmented(document.querySelector("[data-pred]").parentElement, "pred", (v) => latency.setMode(v));

  const inside = new InsideView($("#inside-canvas"), $("#inside-caption"));
  const steps = [...document.querySelectorAll(".step")];
  const stepIO = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) { steps.forEach((s) => s.classList.toggle("is-active", s === e.target)); inside.setStep(+e.target.dataset.step); }
  }), { rootMargin: "-45% 0px -45% 0px" });
  steps.forEach((s) => stepIO.observe(s));
  steps[0].classList.add("is-active");

  addEventListener("resize", () => { hero && hero.resize(); latency.resize(); inside.resize(); });

  const state = {};
  let last = performance.now(), timing = [], lastText = 0, lastModel = 0;
  function frame(t) {
    const dt = (t - last) / 1000; last = t;
    const heroOn = isVis("top"), insideOn = isVis("model");
    const stream = source === "synthetic" ? synth : steer;
    if ((heroOn || insideOn) && !(reduced && source === "synthetic" && t - lastModel < 250)) {
      totals[source] += stream.advance(reduced && source === "synthetic" ? 0 : dt);
      const ctx = stream.context(400);
      const t0 = performance.now();
      const result = model.predict(ctx);
      timing.push(performance.now() - t0); if (timing.length > 60) timing.shift();
      lastModel = t;
      const cvf = constantVelocity(ctx);
      const truth = stream.future();
      Object.assign(state, { context: ctx, result, truth });
      // absolute index of "now" in this stream
      const nowAbs = totals[source] - stream.lead;
      errs.push(nowAbs + 20, result.forecast[19], cvf[19]);
      errs.resolve(stream, totals[source]);
      if (heroOn && hero) { hero.update(stream.past(60), result.forecast, truth, cvf); hero.render(t); }
      if (insideOn) inside.draw(state);
      if (t - lastText > 400 && errs.hpf.length > 50) {
        lastText = t;
        $("#hero-error").textContent = `Error at 200 ms, last ${Math.round(errs.hpf.length / 60)} s: HeadPoseFormer ${mean(errs.hpf).toFixed(1)}°, constant velocity ${mean(errs.cv).toFixed(1)}°`;
        $("#hero-timing").textContent = `Each forecast takes ${mean(timing).toFixed(1)} ms in your browser. ${source === "synthetic" ? "The motion is synthetic." : "You are the head."}`;
      }
    }
    if (isVis("latency")) latency.step(dt, t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

// one dot per player, coloured by split; revealed once when scrolled into view
function drawDots(canvas) {
  const N = { train: 10677, val: 1357, test: 1330 };
  const total = N.train + N.val + N.test;
  // deterministic shuffle, so splits are interleaved like a hash split
  const labels = new Uint8Array(total);
  labels.fill(0, 0, N.train); labels.fill(1, N.train, N.train + N.val); labels.fill(2, N.train + N.val);
  let seed = 2026;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = total - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [labels[i], labels[j]] = [labels[j], labels[i]]; }
  const colors = ["#b7c3cf", "#3b75af", "#d64541"];
  let shown = 0, started = false;
  function render(upto) {
    const w = canvas.clientWidth, dpr = Math.min(devicePixelRatio, 2);
    const pitch = w > 900 ? 4.6 : w > 560 ? 4 : 3, cols = Math.floor(w / pitch), rows = Math.ceil(total / cols);
    canvas.style.height = `${rows * pitch}px`;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(rows * pitch * dpr);
    const c = canvas.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = pitch * 0.36;
    for (let i = 0; i < upto; i++) {
      c.fillStyle = colors[labels[i]];
      c.beginPath(); c.arc((i % cols) * pitch + pitch / 2, Math.floor(i / cols) * pitch + pitch / 2, r, 0, 6.2832); c.fill();
    }
  }
  render(0);
  const go = () => {
    if (started) return; started = true;
    if (reduced) { render(total); return; }
    const t0 = performance.now();
    const tick = (t) => { shown = Math.min(total, Math.round(((t - t0) / 1400) * total)); render(shown); if (shown < total) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && go()), { threshold: 0.25 }).observe(canvas);
  addEventListener("resize", () => started && render(shown || total));
}
