// Results charts as SVG, from data.js (generated from results/comparison in the repository).
import { RESULTS } from "./data.js";
import { palette } from "./theme.js";

let RED, INK, MUTED, GRID, BLUE, DOT, LIGHT;
function pal() {
  const p = palette();
  RED = p.predict; INK = p.ink; MUTED = p.muted; GRID = p.grid; BLUE = p.cv;
  DOT = p.dark ? "#7d8fa3" : "#8c9aa8"; LIGHT = p.dark ? "#5d6e80" : "#a3afbb";
}
const fmt = (n) => n.toLocaleString("en-US");
const short = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function tipFor(host) {
  let t = host.querySelector(".tip");
  if (!t) { t = document.createElement("div"); t.className = "tip"; t.setAttribute("role", "status"); host.appendChild(t); }
  return t;
}
function showTip(host, svg, x, y, html) {
  const t = tipFor(host), r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
  t.innerHTML = html;
  t.style.left = `${(x / vb.width) * r.width}px`; t.style.top = `${(y / vb.height) * r.height}px`;
  t.classList.add("is-on");
}
const hideTip = (host) => tipFor(host).classList.remove("is-on");

// label placement per model: [dx, dy, anchor]
const LABELS = {
  "HeadPoseFormer": [12, -12, "start"], "HeadPoseFormer-200": [10, 18, "start"], "Large transformer (GRT-style)": [-12, 20, "end"],
  "GRU-128-200": [10, -10, "start"], "KalmanNet": [-10, -10, "end"], "QuaterNet (adapted)": [10, -8, "start"],
  "MOUNT (adapted)": [10, 14, "start"], "Controlled residual (adapted)": [10, 4, "start"], "GRU": [-8, -9, "end"],
  "TCN": [-9, -8, "end"], "LSTM": [0, -12, "middle"], "SSM (S4D)": [9, 5, "start"],
};
const XMEASURE = {
  ms: { key: "ms", title: "Latency per forecast (ms, log scale)", ticks: [0.2, 0.5, 1, 2, 5, 10], lo: 0.17, hi: 11, f: (v) => `${v} ms` },
  macs: { key: "macs", title: "Multiply–accumulates per forecast (log scale)", ticks: [1e6, 2e6, 5e6, 1e7, 2e7, 5e7, 1e8], lo: 1.5e6, hi: 1.2e8, f: short },
  params: { key: "params", title: "Trainable parameters (log scale)", ticks: [3e4, 1e5, 3e5, 1e6, 2e6], lo: 2.6e4, hi: 2.4e6, f: short },
};

export function scatter(host, measure = "ms") {
  pal();
  const M = XMEASURE[measure];
  const W = Math.max(340, host.clientWidth || 1000), H = Math.round(Math.max(360, Math.min(470, W * 0.5))), L = 64, R = 24, T = 30, B = 62;
  const lx = (v) => L + ((Math.log(v) - Math.log(M.lo)) / (Math.log(M.hi) - Math.log(M.lo))) * (W - L - R);
  const narrow = W < 640;
  const ylo = 4.3, yhi = 5.75, ly = (v) => T + (1 - (v - ylo) / (yhi - ylo)) * (H - T - B);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Error at 200 ms against ${M.title}">`;
  for (let v = 4.4; v <= 5.65; v += 0.2) s += `<line x1="${L}" x2="${W - R}" y1="${ly(v)}" y2="${ly(v)}" stroke="${GRID}"/><text x="${L - 10}" y="${ly(v) + 4}" text-anchor="end" font-size="13" fill="${MUTED}">${v.toFixed(1)}°</text>`;
  for (const t of M.ticks) s += `<line x1="${lx(t)}" x2="${lx(t)}" y1="${T}" y2="${H - B}" stroke="${GRID}" stroke-dasharray="2 4"/><text x="${lx(t)}" y="${H - B + 22}" text-anchor="middle" font-size="13" fill="${MUTED}">${M.f(t)}</text>`;
  s += `<text x="${(L + W - R) / 2}" y="${H - 12}" text-anchor="middle" font-size="14" fill="${MUTED}">${M.title}</text>`;
  s += `<text x="16" y="${T + (H - T - B) / 2}" transform="rotate(-90 16 ${T + (H - T - B) / 2})" text-anchor="middle" font-size="14" fill="${MUTED}">Error at 200 ms</text>`;
  // reference baselines (no learned parameters)
  const above = RESULTS.baselines.filter((b) => b.err > yhi);
  s += `<text x="${W - R}" y="${T - 4}" text-anchor="end" font-size="13" fill="${MUTED}">Off the top: ${above.map((b) => `${b.name} ${b.err.toFixed(2)}°`).join(", ")}</text>`;
  for (const b of RESULTS.baselines.filter((b) => b.err <= yhi)) {
    const y = ly(b.err);
    s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${MUTED}" stroke-width="1.2" stroke-dasharray="7 5"/>`;
    s += `<text x="${W - R}" y="${y - 7}" text-anchor="end" font-size="13" fill="${MUTED}">${b.name[0].toUpperCase() + b.name.slice(1)}, ${b.err.toFixed(2)}°</text>`;
  }
  const models = [...RESULTS.models].sort((a, b) => (a.name === "HeadPoseFormer") - (b.name === "HeadPoseFormer"));
  models.forEach((m, k) => {
    const x = lx(m[M.key]), y = ly(m.err), hpf = m.name === "HeadPoseFormer", v200 = m.name === "HeadPoseFormer-200";
    const [dx, dy, anchor] = LABELS[m.name] || [10, 4, "start"];
    const col = hpf ? RED : v200 ? (palette().dark ? "#b4605a" : "#e58c88") : DOT;
    const tip = `<b>${esc(m.name)}</b><br>${m.err.toFixed(3)}° at 200 ms<br>${fmt(m.params)} parameters, ${short(m.macs)} MACs<br>${m.ms.toFixed(2)} ms per forecast`;
    s += `<g class="pt${hpf ? " pt-hpf" : ""}" style="--i:${k}" tabindex="0" data-x="${x}" data-y="${y}" data-tip="${esc(tip).replace(/"/g, "&quot;")}" aria-label="${esc(m.name)}: ${m.err.toFixed(2)} degrees, ${M.f(m[M.key])}">`;
    if (hpf) s += `<circle class="halo" cx="${x}" cy="${y}" r="17" fill="${RED}" opacity="0.14"/>`;
    s += `<circle cx="${x}" cy="${y}" r="${hpf ? 8.5 : 6}" fill="${col}" style="stroke: var(--paper)" stroke-width="2"/>`;
    if (!narrow || hpf || m.name.startsWith("Large")) s += `<text x="${x + dx}" y="${y + dy}" text-anchor="${anchor}" font-size="${hpf ? 16 : 13}" font-weight="${hpf ? 700 : 500}" fill="${hpf ? RED : INK}">${esc(narrow && !hpf ? "Large transformer" : m.name)}</text>`;
    s += "</g>";
  });
  s += "</svg>";
  host.innerHTML = s;
  bindTips(host);
}

function bindTips(host) {
  const svg = host.querySelector("svg");
  host.querySelectorAll("[data-tip]").forEach((g) => {
    const on = () => showTip(host, svg, +g.dataset.x, +g.dataset.y, g.dataset.tip);
    g.addEventListener("pointerenter", on); g.addEventListener("focus", on);
    g.addEventListener("pointerleave", () => hideTip(host)); g.addEventListener("blur", () => hideTip(host));
  });
}

export function horizon(host) {
  pal();
  const d = RESULTS.horizon, W = Math.max(330, host.clientWidth || 560), H = Math.round(Math.max(320, Math.min(440, W * 0.4))), L = 44, R = 118, T = 18, B = 48;
  const series = [
    ["Constant velocity", BLUE, 2], ["Last orientation", LIGHT, 2], ["Damped velocity", INK, 2],
    ["HeadPoseFormer", RED, 3.5],
  ];
  const lx = (ms) => L + ((ms - 10) / 190) * (W - L - R), ly = (v) => T + (1 - v / 8) * (H - T - B);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Mean error for each forecast step from 10 to 200 ms">`;
  for (let v = 0; v <= 8; v += 2) s += `<line x1="${L}" x2="${W - R}" y1="${ly(v)}" y2="${ly(v)}" stroke="${GRID}"/><text x="${L - 8}" y="${ly(v) + 4}" text-anchor="end" font-size="13" fill="${MUTED}">${v}°</text>`;
  for (const ms of [10, 50, 100, 150, 200]) s += `<text x="${lx(ms)}" y="${H - B + 20}" text-anchor="middle" font-size="13" fill="${MUTED}">${ms}</text>`;
  s += `<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" font-size="13.5" fill="${MUTED}">Forecast horizon (ms)</text>`;
  const ends = [];
  for (const [name, col, w] of series) {
    const pts = d.ms.map((ms, i) => `${lx(ms).toFixed(1)},${ly(d[name][i]).toFixed(1)}`).join(" ");
    s += `<polyline class="draw" style="--i:${ends.length}" pathLength="1" points="${pts}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
    ends.push([name, col, ly(d[name][19]), d[name][19]]);
  }
  // end labels, nudged apart
  ends.sort((a, b) => a[2] - b[2]);
  for (let i = 1; i < ends.length; i++) if (ends[i][2] - ends[i - 1][2] < 34) ends[i][2] = ends[i - 1][2] + 34;
  for (const [name, col, y, v] of ends) {
    s += `<text x="${W - R + 10}" y="${y - 2}" font-size="13" font-weight="${name === "HeadPoseFormer" ? 700 : 500}" fill="${col}">${name}</text>`;
    s += `<text x="${W - R + 10}" y="${y + 13}" font-size="12.5" fill="${MUTED}">${v.toFixed(2)}°</text>`;
  }
  s += `<line class="hz-cursor" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="${INK}" stroke-width="1" opacity="0"/>`;
  s += `<rect class="hz-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg>`;
  host.innerHTML = s;
  const svg = host.querySelector("svg"), hit = host.querySelector(".hz-hit"), cur = host.querySelector(".hz-cursor");
  hit.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(19, Math.round(((x - L) / (W - L - R)) * 19)));
    const X = lx(d.ms[i]);
    cur.setAttribute("x1", X); cur.setAttribute("x2", X); cur.setAttribute("opacity", 0.3);
    const rows = series.slice().reverse().map(([n, c]) => `<span style="color:${c === INK ? "#fff" : c === LIGHT ? "#c9d2db" : c}">${n}</span> ${d[n][i].toFixed(2)}°`).join("<br>");
    showTip(host, svg, X, ly(d["Constant velocity"][i]) - 4, `<b>${d.ms[i]} ms ahead</b><br>${rows}`);
  });
  hit.addEventListener("pointerleave", () => { cur.setAttribute("opacity", 0); hideTip(host); });
}

export function regime(host) {
  pal();
  const g = RESULTS.regimes, W = Math.max(330, host.clientWidth || 560), H = 400, L = 44, R = 8, T = 34, B = 74;
  const ly = (v) => T + (1 - v / 18) * (H - T - B), gw = (W - L - R) / g.length, bw = Math.min(gw * 0.3, 74);
  const labels = ["Still", "Slow", "Moving", "Fast"], speeds = ["under 5°/s", "5–50°/s", "50–150°/s", "over 150°/s"];
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Error at 200 ms by head speed, damped velocity against HeadPoseFormer">`;
  for (let v = 0; v <= 18; v += 3) s += `<line x1="${L}" x2="${W - R}" y1="${ly(v)}" y2="${ly(v)}" stroke="${GRID}"/><text x="${L - 8}" y="${ly(v) + 4}" text-anchor="end" font-size="13" fill="${MUTED}">${v}°</text>`;
  g.forEach((r, i) => {
    const cx = L + gw * (i + 0.5), imp = Math.round((1 - r.hpf / r.damped) * 100);
    const bar = (x, v, col, name) => `<rect class="grow" style="--i:${i}" x="${x}" y="${ly(v)}" width="${bw}" height="${ly(0) - ly(v)}" rx="3" fill="${col}"><title>${name}: ${v.toFixed(2)}°</title></rect>`;
    s += bar(cx - bw - 2, r.damped, (palette().dark ? "#4d5d6e" : "#9aa7b4"), "Damped velocity") + bar(cx + 2, r.hpf, RED, "HeadPoseFormer");
    s += `<text x="${cx - bw / 2 - 2}" y="${ly(r.damped) - 6}" text-anchor="middle" font-size="12.5" fill="${MUTED}">${r.damped.toFixed(1)}</text>`;
    s += `<text x="${cx + bw / 2 + 2}" y="${ly(r.hpf) - 6}" text-anchor="middle" font-size="12.5" font-weight="700" fill="${RED}">${r.hpf.toFixed(1)}</text>`;
    s += `<text x="${cx}" y="${H - B + 22}" text-anchor="middle" font-size="14" font-weight="650" fill="${INK}">${labels[i]}</text>`;
    s += `<text x="${cx}" y="${H - B + 40}" text-anchor="middle" font-size="12.5" fill="${MUTED}">${speeds[i]}</text>`;
    s += `<text x="${cx}" y="${H - B + 57}" text-anchor="middle" font-size="12.5" fill="${MUTED}">${r.share}% of windows</text>`;
    s += `<text x="${cx}" y="${T - 18}" text-anchor="middle" font-size="13" font-weight="700" fill="${RED}">−${imp}%</text>`;
  });
  s += `<g font-size="13"><rect x="${L + 6}" y="${T + 26}" width="12" height="12" rx="2" fill="${palette().dark ? "#4d5d6e" : "#9aa7b4"}"/><text x="${L + 24}" y="${T + 36}" fill="${INK}">Damped velocity</text>`;
  s += `<rect x="${L + 6}" y="${T + 46}" width="12" height="12" rx="2" fill="${RED}"/><text x="${L + 24}" y="${T + 56}" fill="${INK}">HeadPoseFormer</text></g></svg>`;
  host.innerHTML = s;
}

export function table(el) {
  const rows = [...RESULTS.baselines.map((b) => ({ ...b, name: b.name[0].toUpperCase() + b.name.slice(1), ms: null })), ...RESULTS.models]
    .sort((a, b) => b.err - a.err);
  el.innerHTML = `<thead><tr><th>Model</th><th>Error @200 ms</th><th>@100 ms</th><th>95th pct.</th><th>Parameters</th><th>MACs</th><th>ms per call</th></tr></thead><tbody>` +
    rows.map((r) => `<tr class="${r.name === "HeadPoseFormer" ? "is-hpf" : ""}"><td>${esc(r.name)}</td><td>${r.err.toFixed(3)}°</td><td>${r.err100.toFixed(3)}°</td><td>${r.p95.toFixed(2)}°</td><td>${fmt(r.params)}</td><td>${fmt(r.macs)}</td><td>${r.ms == null ? "–" : r.ms.toFixed(3)}</td></tr>`).join("") + "</tbody>";
}
