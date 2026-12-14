// Head-motion sources sampled at 100 Hz, as [w, x, y, z] quaternions with +y up and the head looking along +z.
import { qmul } from "./model.js";

export const FS = 100;

export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rnd) => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

const axisAngle = (a, ax) => { const s = Math.sin(a / 2); return [Math.cos(a / 2), ax[0] * s, ax[1] * s, ax[2] * s]; };
export const yprToQuat = (yaw, pitch, roll) =>
  qmul(qmul(axisAngle(yaw, [0, 1, 0]), axisAngle(pitch, [1, 0, 0])), axisAngle(roll, [0, 0, 1]));

// rotate a vector by a unit quaternion
export function rotate(q, v) {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
export const forward = (q) => rotate(q, [0, 0, 1]);
// yaw, pitch of the forward axis in degrees (pitch positive = looking up)
export function viewAngles(q) {
  const f = forward(q);
  return [(Math.atan2(f[0], f[2]) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, f[1]))) * 180) / Math.PI];
}

// Synthetic head motion: minimum-jerk head turns between random targets with pauses, a slow sway,
// drift and sensor noise (the same recipe as demo/predict_demo.py in the repository).
export class SyntheticHead {
  constructor(seed = 7) {
    this.rnd = mulberry32(seed);
    this.cur = [0, 0, 0];
    this.plan = [];                    // queued [yaw, pitch, roll] samples
    this.drift = [0, 0, 0];
    this.n = 0;
  }
  _queue() {
    const r = this.rnd, hold = Math.round((0.15 + 0.45 * r()) * FS);
    for (let i = 0; i < hold; i++) this.plan.push(this.cur.slice());
    const target = [(-0.9 + 1.8 * r()), (-0.35 + 0.7 * r()), (-0.15 + 0.3 * r())];
    const dist = Math.hypot(target[0] - this.cur[0], target[1] - this.cur[1], target[2] - this.cur[2]);
    const steps = Math.round(Math.max(0.18, 0.25 + 0.45 * dist) * FS);
    for (let i = 0; i < steps; i++) {
      const s = i / (steps - 1), m = 10 * s ** 3 - 15 * s ** 4 + 6 * s ** 5;
      this.plan.push(this.cur.map((c, k) => c + (target[k] - c) * m));
    }
    this.cur = target;
  }
  next() {
    if (!this.plan.length) this._queue();
    const a = this.plan.shift(), t = this.n++ / FS, sway = 0.03 * Math.sin(2 * Math.PI * 0.3 * t);
    const amp = [1, 0.5, 0.2];
    for (let k = 0; k < 3; k++) this.drift[k] += 0.2 * 0.0008 * gauss(this.rnd);
    const ang = a.map((v, k) => v + sway * amp[k] + this.drift[k] + 0.0005 * gauss(this.rnd));
    return yprToQuat(ang[0], ang[1], ang[2]);
  }
}

// A head that follows a target direction (set from the pointer) through a critically damped spring,
// so cursor movement becomes smooth, head-like rotation.
export class PointerHead {
  constructor() {
    this.target = [0, 0];
    this.ang = [0, 0];
    this.vel = [0, 0];
    this.rnd = mulberry32(3);
  }
  setTarget(yaw, pitch) { this.target = [yaw, pitch]; }
  next() {
    const wn = 11, dt = 1 / FS;
    for (let k = 0; k < 2; k++) {
      const acc = wn * wn * (this.target[k] - this.ang[k]) - 2 * wn * this.vel[k];
      this.vel[k] += acc * dt;
      this.ang[k] += this.vel[k] * dt;
    }
    return yprToQuat(this.ang[0] + 0.0004 * gauss(this.rnd), this.ang[1] + 0.0004 * gauss(this.rnd), 0);
  }
}

// Fixed 100 Hz clock driven by animation frames; keeps `lead` samples of future when the source allows it.
export class Stream {
  constructor(source, lead = 20, keep = 600) {
    this.source = source; this.lead = lead; this.keep = keep;
    this.buf = []; this.acc = 0;
    for (let i = 0; i < 400 + lead; i++) this.buf.push(source.next());
  }
  advance(dtSeconds) {
    this.acc += Math.min(dtSeconds, 0.1) * FS;
    let n = 0;
    while (this.acc >= 1) { this.buf.push(this.source.next()); this.acc -= 1; n++; }
    if (this.buf.length > this.keep) this.buf.splice(0, this.buf.length - this.keep);
    return n;
  }
  // index of "now": the newest sample that has `lead` samples of future after it
  get now() { return this.buf.length - 1 - this.lead; }
  context(n = 400) { return this.buf.slice(this.now - n + 1, this.now + 1); }
  future() { return this.buf.slice(this.now + 1, this.now + 1 + this.lead); }
  past(n) { return this.buf.slice(this.now - n + 1, this.now + 1); }
}
