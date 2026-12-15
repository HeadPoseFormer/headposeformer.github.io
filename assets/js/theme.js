// Light and dark themes: the CSS variables are the single source of colour; drawings read them from here.
const KEYS = ["paper", "surface", "ink", "muted", "rule", "soft", "grid", "predict", "cv", "past", "prior",
  "f-omega", "f-tilt", "f-speed", "f-acc", "train", "val", "test", "token-pos", "token-neg", "token-zero", "panel"];
let cache = null;
const listeners = new Set();

export function palette() {
  if (!cache) {
    const cs = getComputedStyle(document.documentElement);
    cache = {};
    for (const k of KEYS) cache[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = cs.getPropertyValue(`--${k}`).trim();
    cache.dark = document.documentElement.dataset.theme === "dark";
  }
  return cache;
}
export const onTheme = (fn) => listeners.add(fn);

export function setTheme(t, remember = true) {
  document.documentElement.dataset.theme = t;
  if (remember) { try { localStorage.setItem("hpf-theme", t); } catch { /* storage unavailable */ } }
  cache = null;
  const p = palette();
  listeners.forEach((fn) => fn(p));
}

export function initThemeToggle(button) {
  const sync = () => {
    const dark = document.documentElement.dataset.theme === "dark";
    button.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    button.setAttribute("aria-pressed", String(dark));
  };
  button.addEventListener("click", () => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    sync();
  });
  // follow the system setting until the visitor chooses
  const mq = matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", (e) => {
    let stored = null;
    try { stored = localStorage.getItem("hpf-theme"); } catch { /* ignore */ }
    if (!stored) { setTheme(e.matches ? "dark" : "light", false); sync(); }
  });
  sync();
}

// hex or rgb() colour with alpha
export function alpha(color, a) {
  if (color.startsWith("#")) {
    const h = color.length === 4 ? color.slice(1).split("").map((c) => c + c).join("") : color.slice(1);
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  return color.replace(/rgb\(([^)]+)\)/, `rgba($1, ${a})`);
}
