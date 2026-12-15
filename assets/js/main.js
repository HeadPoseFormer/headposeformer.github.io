import { loadModel, constantVelocity, angleDeg } from "./model.js";
import { SyntheticHead, PointerHead, Stream } from "./motion.js";
import { LatencyView } from "./latency.js";
import { TaskFig, InvarianceFig, TokensFig, AttentionFig, ForecastFig, GainsFig } from "./method.js";
import { scatter, horizon, regime, table } from "./charts.js";
import { initThemeToggle, onTheme, palette } from "./theme.js";

const $ = (s) => document.querySelector(s);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ── visibility, so only what is on screen uses the CPU ──
const visible = new Map();
const io = new IntersectionObserver((es) => es.forEach((e) => visible.set(e.target.id, e.isIntersecting)), { rootMargin: "120px" });
["top", "latency", "fig-task", "fig-invariance", "fig-tokens", "fig-attention", "fig-forecast"].forEach((id) => io.observe(document.getElementById(id)));
const isVis = (id) => visible.get(id) === true || (visible.get(id) === undefined && id === "top");

// ── navigation and theme ──
const nav = $("#nav");
addEventListener("scroll", () => nav.classList.toggle("is-scrolled", scrollY > 10), { passive: true });
initThemeToggle($("#theme-toggle"));

// ── static parts: charts, table, dots, copy button ──
let xMeasure = "ms";
const scatterHost = $("#chart-scatter");
const drawCharts = () => { scatter(scatterHost, xMeasure); horizon($("#chart-horizon")); regime($("#chart-regime")); };
drawCharts();
table($("#results-table"));
segmented(document.querySelector("[data-x]").parentElement, "x", (v) => { xMeasure = v; scatter(scatterHost, v); });
let chartW = innerWidth;
addEventListener("resize", () => { if (Math.abs(innerWidth - chartW) >= 40) { chartW = innerWidth; drawCharts(); } });
onTheme(drawCharts);

$("#copy-bib").addEventListener("click", async (e) => {
  const text = $("#bibtex").innerText;
  try { await navigator.clipboard.writeText(text); e.target.textContent = "Copied"; }
  catch { const r = document.createRange(); r.selectNodeContents($("#bibtex")); getSelection().removeAllRanges(); getSelection().addRange(r); e.target.textContent = "Selected, press Ctrl+C"; }
  setTimeout(() => (e.target.textContent = "Copy BibTeX"), 1800);
});

const dots = drawDots($("#dots-canvas"));

// ── scroll-triggered motion ──
const once = (els, threshold, fn) => {
  const o = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { fn(e.target); o.unobserve(e.target); } }), { threshold });
  els.forEach((el) => o.observe(el));
};
once(document.querySelectorAll(".reveal"), 0.18, (el) => el.classList.add("is-in"));
once(document.querySelectorAll(".chart"), 0.3, (el) => { el.classList.add("is-in"); setTimeout(() => el.classList.add("played"), reduced ? 0 : 3400); });
once(document.querySelectorAll("[data-count]"), 0.5, (el) => {
  if (reduced) return;
  const to = +el.dataset.count, dec = +el.dataset.dec, unit = el.dataset.unit, t0 = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / 1300), v = to * (1 - Math.pow(1 - k, 4));
    el.textContent = `${v.toFixed(dec)}${unit}`;
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

// chapter rail: shown beside the method section, follows the chapter you are reading
(function rail() {
  const railEl = $("#rail"), fill = $("#rail-fill"), section = $("#model");
  const links = [...railEl.querySelectorAll("a")];
  new IntersectionObserver((es) => es.forEach((e) => railEl.classList.toggle("is-on", e.isIntersecting)), { rootMargin: "-30% 0px -30% 0px" }).observe(section);
  const heads = links.map((a) => document.getElementById(a.dataset.ch).closest(".chapter"));
  const update = () => {
    const r = section.getBoundingClientRect(), mid = innerHeight * 0.5;
    const k = Math.max(0, Math.min(1, (mid - r.top) / r.height));
    fill.style.height = `${(k * 100).toFixed(1)}%`;
    let active = 0;
    heads.forEach((h, i) => { if (h.getBoundingClientRect().top < mid) active = i; });
    links.forEach((a, i) => { a.classList.toggle("is-active", i === active && k > 0 && k < 1); a.classList.toggle("is-done", i < active); });
  };
  addEventListener("scroll", update, { passive: true });
  update();
})();
onTheme(() => dots.redraw());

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

  let hero = null;
  try { const { HeroScene } = await import("./hero.js"); hero = new HeroScene($("#hero-canvas")); hero.setTheme(palette()); }
  catch (err) { console.error(err); }
  const stage = $(".hero-stage");
  if (!hero) { stage.classList.add("no-webgl"); $("#hero-timing").textContent = "3D view unavailable in this browser; the other demos still run."; }
  onTheme((p) => hero && hero.setTheme(p));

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
    pointerHead.setTarget(((e.clientX - r.left) / r.width - 0.5) * 2.1, (0.5 - (e.clientY - r.top) / r.height) * 1.0);
  };
  $("#hero-canvas").addEventListener("pointermove", aim);
  $("#hero-canvas").addEventListener("pointerdown", aim);

  // rolling error at 200 ms: each forecast is checked against the sample that arrives 20 steps later
  const errs = {
    pending: [], hpf: [], cv: [],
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

  // latency viewer
  const latency = new LatencyView($("#latency-canvas"), $("#latency-readout"), model, $("#latency-bars"));
  const range = $("#latency-range"), out = $("#latency-value");
  range.addEventListener("input", () => { out.textContent = `${range.value} ms`; latency.setLatency(+range.value); });
  segmented(document.querySelector("[data-pred]").parentElement, "pred", (v) => latency.setMode(v));

  // method figures
  const figs = {
    task: new TaskFig($("#fig-task")), inv: new InvarianceFig($("#fig-invariance")), tokens: new TokensFig($("#fig-tokens")),
    att: new AttentionFig($("#fig-attention")), fc: new ForecastFig($("#fig-forecast")), gains: new GainsFig($("#fig-gains")),
  };
  const figByCanvas = new Map(Object.values(figs).map((f) => [f.canvas, f]));
  once([...figByCanvas.keys()], 0.35, (el) => figByCanvas.get(el).start());
  io.observe($("#fig-gains"));
  let yaw = 0, spin = !reduced, head = "all";
  const yawRange = $("#yaw-range"), yawOut = $("#yaw-value"), spinBox = $("#yaw-spin");
  spinBox.checked = spin;
  yawRange.addEventListener("input", () => { yaw = +yawRange.value; yawOut.textContent = `${yaw}°`; spin = false; spinBox.checked = false; });
  spinBox.addEventListener("change", () => { spin = spinBox.checked; });
  segmented(document.querySelector("[data-head]").parentElement, "head", (v) => { head = v; });
  const drawGains = (g) => figs.gains.draw(g);
  let gains = null;

  addEventListener("resize", () => { hero && hero.resize(); latency.resize(); Object.values(figs).forEach((f) => f.resize()); gains && drawGains(gains); });
  onTheme(() => gains && drawGains(gains));

  const state = {};
  let last = performance.now(), timing = [], lastText = 0, lastFig = 0;
  function frame(t) {
    const dt = (t - last) / 1000; last = t;
    const figOn = ["fig-task", "fig-invariance", "fig-tokens", "fig-attention", "fig-forecast", "fig-gains"].some(isVis);
    const heroOn = isVis("top");
    const stream = source === "synthetic" ? synth : steer;
    if (heroOn || figOn) {
      totals[source] += stream.advance(reduced && source === "synthetic" ? 0 : dt);
      const ctx = stream.context(400);
      const t0 = performance.now();
      const result = model.predict(ctx);
      timing.push(performance.now() - t0); if (timing.length > 60) timing.shift();
      const cvf = constantVelocity(ctx);
      const truth = stream.future();
      Object.assign(state, { context: ctx, result, truth });
      if (!gains) { gains = result.gains; drawGains(gains); }
      errs.push(totals[source] - stream.lead + 20, result.forecast[19], cvf[19]);
      errs.resolve(stream, totals[source]);
      if (heroOn && hero) { hero.update(stream.past(60), result.forecast, truth, cvf); hero.render(t); }
      // method figures at ~30 fps
      if (figOn && t - lastFig > 33) {
        lastFig = t;
        if (spin) { yaw = (yaw + dt * 40) % 360; yawRange.value = Math.round(yaw / 5) * 5; yawOut.textContent = `${Math.round(yaw)}°`; }
        if (isVis("fig-task")) figs.task.draw(state);
        if (isVis("fig-invariance")) figs.inv.draw(state, yaw, $("#cap-invariance"));
        if (isVis("fig-tokens")) figs.tokens.draw(state);
        if (isVis("fig-attention")) figs.att.draw(state, head, $("#cap-attention"));
        if (isVis("fig-forecast")) figs.fc.draw(state, $("#cap-forecast"));
        if (isVis("fig-gains") && gains && figs.gains.animating()) drawGains(gains);
      }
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
  const labels = new Uint8Array(total);
  labels.fill(0, 0, N.train); labels.fill(1, N.train, N.train + N.val); labels.fill(2, N.train + N.val);
  let seed = 2026;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = total - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [labels[i], labels[j]] = [labels[j], labels[i]]; }
  let shown = 0, started = false;
  function render(upto) {
    const p = palette(), colors = [p.train, p.val, p.test];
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
    if (reduced) { shown = total; render(total); return; }
    const t0 = performance.now();
    const tick = (t) => { shown = Math.min(total, Math.round(((t - t0) / 1400) * total)); render(shown); if (shown < total) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && go()), { threshold: 0.25 }).observe(canvas);
  addEventListener("resize", () => started && render(shown || total));
  return { redraw: () => started && render(shown || total) };
}
