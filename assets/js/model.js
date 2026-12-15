// HeadPoseFormer forward pass in plain JavaScript.
// A line-by-line port of TransformerModel in train/train_transformer.py (context 100, d 64, 3 blocks, 4 heads),
// using the released checkpoint (model/weights/headposeformer.pt exported to weights.bin).
// Besides the forecast it returns the intermediate values the page visualises: features, tokens, attention
// of the readout token, the velocity prior and the learned correction.

const FS = 100, HORIZON = 20, CONTEXT = 100, VEL_SCALE = 1 / 3, D = 64, HEADS = 4, PATCH = 5;
const N_TOK = Math.floor((CONTEXT - 1) / PATCH);          // 19 patch tokens
const N_FEAT = 10;

export function qmul(a, b) {
  const [aw, ax, ay, az] = a, [bw, bx, by, bz] = b;
  return [aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by,
          aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw];
}
export const qconj = (q) => [q[0], -q[1], -q[2], -q[3]];
const smallLog = (dq) => [2 * dq[0] * dq[1], 2 * dq[0] * dq[2], 2 * dq[0] * dq[3]];
export const angularVelocity = (qp, qn) => smallLog(qmul(qconj(qp), qn)).map((v) => v * FS);   // rad/s, head frame
function qexp(p) {                                         // 4th-order polynomial, as in the model
  const a = p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
  const s = 0.5 - a / 48 + (a * a) / 3840;
  return [1 - a / 8 + (a * a) / 384, p[0] * s, p[1] * s, p[2] * s];
}
const normalise = (q) => { const n = Math.hypot(...q) || 1; return q.map((v) => v / n); };

function erf(x) {                                          // Abramowitz & Stegun 7.1.26 (|error| < 1.5e-7)
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}
const gelu = (x) => 0.5 * x * (1 + erf(x / Math.SQRT2));

function layerNorm(x, n, w, b, out, eps = 1e-5) {          // x and out: rows of length n, in place allowed
  for (let r = 0; r < x.length / n; r++) {
    let m = 0, v = 0;
    for (let i = 0; i < n; i++) m += x[r * n + i];
    m /= n;
    for (let i = 0; i < n; i++) { const d = x[r * n + i] - m; v += d * d; }
    const inv = 1 / Math.sqrt(v / n + eps);
    for (let i = 0; i < n; i++) out[r * n + i] = (x[r * n + i] - m) * inv * w[i] + b[i];
  }
  return out;
}
function linear(x, rows, nin, W, bias, nout) {             // W: [nout, nin] (PyTorch layout)
  const y = new Float64Array(rows * nout);
  for (let r = 0; r < rows; r++) {
    for (let o = 0; o < nout; o++) {
      let s = bias ? bias[o] : 0;
      const wo = o * nin, xr = r * nin;
      for (let i = 0; i < nin; i++) s += W[wo + i] * x[xr + i];
      y[r * nout + o] = s;
    }
  }
  return y;
}

// (L+1) orientations → L × 10 features: ω (3, scaled), tilt (3), speed (1), Δω (3)
export function motionFeatures(seq) {
  const L = seq.length - 1, raw = new Float64Array(L * N_FEAT);
  for (let s = 0; s < L; s++) {
    const w = angularVelocity(seq[s], seq[s + 1]).map((v) => v * VEL_SCALE);
    const q = seq[s + 1];
    const up = qmul(qmul(qconj(q), [0, 0, 1, 0]), q);
    const o = s * N_FEAT;
    raw[o] = w[0]; raw[o + 1] = w[1]; raw[o + 2] = w[2];
    raw[o + 3] = up[1]; raw[o + 4] = up[2]; raw[o + 5] = up[3];
    raw[o + 6] = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2] + 1e-8);
    for (let k = 0; k < 3; k++) raw[o + 7 + k] = s === 0 ? 0 : (w[k] - raw[o - N_FEAT + k]) * 10;
  }
  return raw;
}

export async function loadModel(base = "assets/model/") {
  const [man, bin] = await Promise.all([
    fetch(base + "weights.json").then((r) => r.json()),
    fetch(base + "weights.bin").then((r) => r.arrayBuffer()),
  ]);
  return fromBuffers(man, bin);
}

export function fromBuffers(man, bin) {
  const all = new Float32Array(bin);
  const P = {};
  for (const t of man.tensors) {
    const n = t.shape.reduce((a, b) => a * b, 1);
    P[t.name] = all.subarray(t.offset, t.offset + n);
  }
  return new HeadPoseFormer(P);
}

export class HeadPoseFormer {
  constructor(P) { this.P = P; }

  // context: array of [w, x, y, z] (oldest first, 100 Hz); only the newest 100 are used.
  predict(context) {
    const P = this.P;
    const seq = context.slice(-CONTEXT);
    const L = seq.length - 1;                                // 99 feature steps

    // 1. heading-invariant features: ω (3, scaled), tilt (3), speed (1), Δω (3)
    const raw = motionFeatures(seq);
    const f = layerNorm(raw, N_FEAT, P["feat_norm.weight"], P["feat_norm.bias"], new Float64Array(L * N_FEAT));

    // 2. motion tokens: strided Conv1d over the newest 95 steps + recency embedding, plus the readout token
    const T = N_TOK + 1, start = L - N_TOK * PATCH;
    let x = new Float64Array(T * D);
    const Wc = P["embed.weight"], bc = P["embed.bias"], pos = P["pos"];
    for (let j = 0; j < N_TOK; j++) {
      for (let o = 0; o < D; o++) {
        let s = bc[o];
        for (let c = 0; c < N_FEAT; c++) {
          for (let k = 0; k < PATCH; k++) s += Wc[(o * N_FEAT + c) * PATCH + k] * f[(start + j * PATCH + k) * N_FEAT + c];
        }
        x[j * D + o] = s + pos[j * D + o];
      }
    }
    const ro = linear(f.subarray((L - 1) * N_FEAT, L * N_FEAT), 1, N_FEAT, P["readout.weight"], P["readout.bias"], D);
    for (let o = 0; o < D; o++) x[N_TOK * D + o] = ro[o] + P["readout_bias"][o];
    const tokens = Float64Array.from(x);

    // 3. three pre-norm transformer blocks; keep the readout token's attention
    const attention = [];
    const dh = D / HEADS, scale = 1 / Math.sqrt(dh);
    for (let b = 0; b < 3; b++) {
      const p = (n) => P[`blocks.${b}.${n}`];
      const h1 = layerNorm(x, D, p("n1.weight"), p("n1.bias"), new Float64Array(T * D));
      const qkv = linear(h1, T, D, p("qkv.weight"), p("qkv.bias"), 3 * D);
      const y = new Float64Array(T * D);
      const blockAtt = [];
      for (let h = 0; h < HEADS; h++) {
        for (let i = 0; i < T; i++) {
          const att = new Float64Array(T);
          let mx = -Infinity;
          for (let j = 0; j < T; j++) {
            let s = 0;
            for (let d = 0; d < dh; d++) s += qkv[i * 3 * D + h * dh + d] * qkv[j * 3 * D + D + h * dh + d];
            att[j] = s * scale; if (att[j] > mx) mx = att[j];
          }
          let z = 0;
          for (let j = 0; j < T; j++) { att[j] = Math.exp(att[j] - mx); z += att[j]; }
          for (let j = 0; j < T; j++) att[j] /= z;
          for (let d = 0; d < dh; d++) {
            let s = 0;
            for (let j = 0; j < T; j++) s += att[j] * qkv[j * 3 * D + 2 * D + h * dh + d];
            y[i * D + h * dh + d] = s;
          }
          if (i === T - 1) blockAtt.push(Array.from(att));
        }
      }
      attention.push(blockAtt);
      const pr = linear(y, T, D, p("proj.weight"), p("proj.bias"), D);
      for (let i = 0; i < x.length; i++) x[i] += pr[i];
      const h2 = layerNorm(x, D, p("n2.weight"), p("n2.bias"), new Float64Array(T * D));
      const ff = linear(h2, T, D, p("ff.0.weight"), p("ff.0.bias"), 2 * D).map(gelu);
      const ff2 = linear(ff, T, 2 * D, p("ff.2.weight"), p("ff.2.bias"), D);
      for (let i = 0; i < x.length; i++) x[i] += ff2[i];
    }

    // 4. forecast head on the readout token: learned velocity prior + 0.1 × correction
    const zr = layerNorm(x.subarray(N_TOK * D), D, P["norm.weight"], P["norm.bias"], new Float64Array(D));
    const hid = linear(zr, 1, D, P["head.0.weight"], P["head.0.bias"], 128).map(gelu);
    const corr = linear(hid, 1, 128, P["head.2.weight"], P["head.2.bias"], HORIZON * 3);
    const wLast = angularVelocity(seq[seq.length - 2], seq[seq.length - 1]);
    const qLast = seq[seq.length - 1];
    const prior = [], correction = [], forecast = [], priorPoses = [];
    for (let h = 0; h < HORIZON; h++) {
      const g = P["cv_gain"][h];
      const pv = [g * wLast[0], g * wLast[1], g * wLast[2]];
      const cv = [0.1 * corr[h * 3], 0.1 * corr[h * 3 + 1], 0.1 * corr[h * 3 + 2]];
      prior.push(pv); correction.push(cv);
      forecast.push(normalise(qmul(qLast, qexp([pv[0] + cv[0], pv[1] + cv[1], pv[2] + cv[2]]))));
      priorPoses.push(normalise(qmul(qLast, qexp(pv))));
    }
    return { forecast, priorPoses, prior, correction, features: raw, normFeatures: f, tokens, attention, gains: Array.from(P["cv_gain"]) };
  }
}

// constant-velocity baseline: repeat the last 10 ms rotation
export function constantVelocity(context) {
  const q0 = context[context.length - 2], q1 = context[context.length - 1];
  const w = angularVelocity(q0, q1).map((v) => v / FS);
  const out = [];
  for (let h = 1; h <= HORIZON; h++) out.push(normalise(qmul(q1, qexp(w.map((v) => v * h)))));
  return out;
}

export function angleDeg(a, b) {                           // geodesic angle, atan2 form
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  let dn = 0, sn = 0;
  for (let i = 0; i < 4; i++) { dn += (a[i] - s * b[i]) ** 2; sn += (a[i] + s * b[i]) ** 2; }
  return (2 * Math.atan2(Math.sqrt(dn), Math.sqrt(sn)) * 180) / Math.PI;
}
