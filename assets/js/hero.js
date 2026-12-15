// Hero: a head wearing a headset, moved by a 100 Hz motion stream; HeadPoseFormer runs in the browser on
// every frame and its 200 ms forecast is drawn on a dome of gaze directions in front of the head.
import * as THREE from "../vendor/three.module.min.js";
import { constantVelocity, angleDeg } from "./model.js";
import { forward } from "./motion.js";

const C = {
  clay: 0xd5dbe2, shell: 0xf6f7f9, glass: 0x18222c, predict: 0xd64541, cv: 0x3b75af,
  ink: 0x14212d, past: 0x97a5b3, grid: 0xb9c3ce,
};
const R = 3.1;                       // radius of the gaze dome
const HEAD_Y = 0;                    // head centre

export class HeroScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.camBase = new THREE.Vector3(-4.1, 1.9, -7.7);
    this.camTarget = new THREE.Vector3(0.9, -0.4, 2.0);
    this.showCV = true;
    this._lights();
    this._head();
    this._dome();
    this._trails();
    this.resize();
  }

  _lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xffffff, 0xc9d2dc, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(-3, 5, -2.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -3; key.shadow.camera.right = 3; key.shadow.camera.top = 3; key.shadow.camera.bottom = -3;
    key.shadow.radius = 6;
    s.add(key);
    const rim = new THREE.DirectionalLight(0xdfe8f3, 1.1);
    rim.position.set(3, 2, 4);
    s.add(rim);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.12 }));
    this.ground = ground; this.hemi = s.children[0];
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.95;
    ground.receiveShadow = true;
    s.add(ground);
  }

  _head() {
    const clay = new THREE.MeshStandardMaterial({ color: C.clay, roughness: 0.82 });
    const shell = new THREE.MeshStandardMaterial({ color: C.shell, roughness: 0.38, metalness: 0.05 });
    const glass = new THREE.MeshStandardMaterial({ color: C.glass, roughness: 0.12, metalness: 0.5 });
    const strapM = new THREE.MeshStandardMaterial({ color: 0x5d6b79, roughness: 0.75 });
    const accent = new THREE.MeshStandardMaterial({ color: C.predict, emissive: C.predict, emissiveIntensity: 0.9 });

    // torso stays still; the head group rotates
    const bust = new THREE.Group();
    const shoulders = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), clay);
    shoulders.scale.set(1.25, 0.62, 0.62);
    shoulders.position.y = -1.95;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.31, 0.9, 32), clay);
    neck.position.y = -1.15;
    [shoulders, neck].forEach((m) => { m.castShadow = true; m.receiveShadow = true; bust.add(m); });
    this.scene.add(bust);

    const head = new THREE.Group();
    head.position.y = HEAD_Y;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.62, 64, 48), clay);
    skull.scale.set(0.9, 1.08, 1.0);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.45, 48, 32), clay);
    jaw.scale.set(0.95, 0.8, 1.0);
    jaw.position.set(0, -0.38, 0.12);
    const ears = [-1, 1].map((s) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), clay);
      e.scale.set(0.5, 1, 0.75); e.position.set(0.55 * s, -0.05, -0.02); return e;
    });
    // headset: shell, visor glass, strap, top strap, accent light
    const body = new THREE.Mesh(roundedBox(0.92, 0.48, 0.42, 0.14), shell);
    body.position.set(0, 0.04, 0.6);
    const visor = new THREE.Mesh(roundedBox(0.84, 0.38, 0.06, 0.1), glass);
    visor.position.set(0, 0.04, 0.82);
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.02), accent);
    light.position.set(0, -0.135, 0.855);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.04, 16, 80), strapM);
    strap.rotation.x = Math.PI / 2; strap.scale.set(0.95, 1.12, 1); strap.position.set(0, 0.06, 0.0);
    const top = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.035, 16, 80, Math.PI), strapM);
    top.rotation.y = Math.PI / 2; top.position.set(0, 0.08, -0.02); top.scale.set(1, 1.05, 1);
    const pad = new THREE.Mesh(roundedBox(0.36, 0.3, 0.16, 0.07), shell);
    pad.position.set(0, 0.08, -0.62);
    [skull, jaw, ...ears, body, visor, light, strap, top, pad].forEach((m) => { m.castShadow = true; head.add(m); });
    this.head = head;
    this.scene.add(head);
  }

  _dome() {
    // faint patch of the gaze sphere: lines of equal yaw and pitch
    const g = new THREE.Group();
    const mat = new THREE.LineBasicMaterial({ color: C.grid, transparent: true, opacity: 0.5 });
    this.gridMat = mat;
    const dir = (yaw, pitch) => {
      const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
      return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(R);
    };
    for (let yaw = -60; yaw <= 60; yaw += 15) {
      const pts = []; for (let p = -30; p <= 30; p += 2) pts.push(dir(yaw, p));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
    }
    for (let p = -30; p <= 30; p += 10) {
      const pts = []; for (let yaw = -60; yaw <= 60; yaw += 2) pts.push(dir(yaw, p));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
    }
    g.position.y = HEAD_Y;
    this.scene.add(g);
  }

  _trails() {
    const mk = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity });
    this.mats = { past: mk(C.past), predict: mk(C.predict), cv: mk(C.cv, 0.9), ink: mk(C.ink) };
    this.tubes = {};
    this.truthDots = [];
    const dotGeo = new THREE.SphereGeometry(0.022, 12, 8);
    for (let i = 0; i < 10; i++) {
      const d = new THREE.Mesh(dotGeo, this.mats.ink); this.truthDots.push(d); this.scene.add(d);
    }
    this.nowDot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 12), this.mats.ink);
    this.predDot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 24, 16), this.mats.predict);
    this.cvDot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 12), this.mats.cv);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.135, 48), new THREE.MeshBasicMaterial({ color: C.predict, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    [this.nowDot, this.predDot, this.cvDot, this.ring].forEach((m) => this.scene.add(m));
    const rayMat = new THREE.LineBasicMaterial({ color: C.ink, transparent: true, opacity: 0.25 });
    this.rayMat = rayMat;
    this._frustum();
    this.ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), rayMat);
    this.scene.add(this.ray);
  }

  _frustum() {
    // the frame the headset will render for the forecast pose: a translucent pyramid from the visor
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(5 * 3), 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
    this.frustum = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: C.predict, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    const eg = new THREE.BufferGeometry();
    eg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(8 * 3 * 2), 3));
    this.frustumEdges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: C.predict, transparent: true, opacity: 0.55 }));
    this.scene.add(this.frustum, this.frustumEdges);
    // soft glow sprite on the forecast point
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const x = cv.getContext("2d"), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,0.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), color: C.predict, transparent: true, opacity: 0.55, depthWrite: false }));
    this.glow.scale.set(0.55, 0.55, 1);
    this.scene.add(this.glow);
  }

  _placeFrustum(q) {
    const apex = new THREE.Vector3(0, HEAD_Y, 0);
    const f = forward(q), fwd = new THREE.Vector3(f[0], f[1], f[2]).normalize();
    apex.addScaledVector(fwd, 0.9);
    const centre = new THREE.Vector3(0, HEAD_Y, 0).addScaledVector(fwd, R);
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();
    const up = new THREE.Vector3().crossVectors(fwd, right).normalize();
    const hw = 0.34, hh = 0.21;
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => centre.clone().addScaledVector(right, a * hw).addScaledVector(up, b * hh));
    const pos = this.frustum.geometry.attributes.position;
    [apex, ...corners].forEach((v, i) => pos.setXYZ(i, v.x, v.y, v.z));
    pos.needsUpdate = true; this.frustum.geometry.computeBoundingSphere();
    const e = this.frustumEdges.geometry.attributes.position, segs = [];
    corners.forEach((cn, i) => { segs.push(apex, cn); segs.push(cn, corners[(i + 1) % 4]); });
    segs.forEach((v, i) => e.setXYZ(i, v.x, v.y, v.z));
    e.needsUpdate = true; this.frustumEdges.geometry.computeBoundingSphere();
  }

  setTheme(p) {
    const dark = p.dark;
    this.gridMat.color.set(dark ? 0x3b4a59 : C.grid); this.gridMat.opacity = dark ? 0.7 : 0.5;
    const ink = new THREE.Color(p.ink);
    this.mats.ink.color.copy(ink); this.rayMat.color.copy(ink); this.rayMat.opacity = dark ? 0.35 : 0.25;
    this.mats.past.color.set(p.past);
    [this.mats.predict.color, this.ring.material.color, this.frustum.material.color, this.frustumEdges.material.color, this.glow.material.color]
      .forEach((col) => col.set(p.predict));
    this.mats.cv.color.set(p.cv);
    this.ground.material.opacity = dark ? 0.45 : 0.12;
    this.hemi.intensity = dark ? 1.0 : 1.35;
    this.renderer.toneMappingExposure = dark ? 0.95 : 1.05;
  }

  _tube(key, quats, radius, mat) {
    if (this.tubes[key]) { this.scene.remove(this.tubes[key]); this.tubes[key].geometry.dispose(); }
    if (!quats || quats.length < 2) { this.tubes[key] = null; return; }
    const pts = quats.map((q) => toPoint(q));
    const curve = new THREE.CatmullRomCurve3(pts);
    const t = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 2), radius, 8, false), mat);
    this.tubes[key] = t;
    this.scene.add(t);
  }

  // past: recent orientations up to now; forecast: 20 predicted; truth: 20 true (may be empty)
  update(past, forecast, truth, cvForecast) {
    const now = past[past.length - 1];
    this.head.quaternion.set(now[1], now[2], now[3], now[0]);
    this._tube("past", past, 0.018, this.mats.past);
    this._tube("pred", [now, ...forecast], 0.038, this.mats.predict);
    this._tube("cv", this.showCV ? [now, ...cvForecast] : null, 0.016, this.mats.cv);
    this.cvDot.visible = this.showCV;
    if (this.showCV) this.cvDot.position.copy(toPoint(cvForecast[cvForecast.length - 1]));
    const pn = toPoint(now);
    this.nowDot.position.copy(pn);
    const pe = toPoint(forecast[forecast.length - 1]);
    this.predDot.position.copy(pe);
    this.ring.position.copy(pe);
    this.ring.lookAt(0, HEAD_Y, 0);
    this.glow.position.copy(pe);
    this._placeFrustum(forecast[forecast.length - 1]);
    this.truthDots.forEach((d, i) => {
      const q = truth && truth[i * 2 + 1];
      d.visible = !!q;
      if (q) d.position.copy(toPoint(q));
    });
    const head = new THREE.Vector3(0, HEAD_Y, 0);
    const vis = pn.clone().sub(head).normalize().multiplyScalar(0.9).add(head);
    this.ray.geometry.setFromPoints([vis, pn]);
  }

  render(t) {
    // slow camera drift so the scene never looks frozen
    // entrance: the camera glides in from further away and higher up
    if (this.t0 == null) this.t0 = t;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const k = reduced ? 1 : 1 - Math.pow(1 - Math.min(1, (t - this.t0) / 2600), 3);
    const cam = this.camBase.clone().add(new THREE.Vector3(-2.2, 1.6, -4.5).multiplyScalar(1 - k));
    cam.x += Math.sin(t * 0.00011) * 0.35;
    cam.y += Math.sin(t * 0.00017) * 0.12;
    this.camera.position.copy(cam);
    this.camera.lookAt(this.camTarget);
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep the head and the dome in frame on narrow screens
    const portrait = w / h < 1;
    this.camera.fov = portrait ? 40 : 30;
    this.camBase.set(...(portrait ? [-4.8, 2.4, -9.6] : [-4.1, 1.9, -7.7]));
    this.camTarget.set(...(portrait ? [1.25, -0.55, 2.1] : [0.9, -0.4, 2.0]));
    this.camera.updateProjectionMatrix();
  }
}

function toPoint(q) {
  const f = forward(q);
  return new THREE.Vector3(f[0] * R, f[1] * R + HEAD_Y, f[2] * R);
}

function roundedBox(w, h, d, r) {
  // extruded rounded rectangle (front face w × h, depth d)
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 4, curveSegments: 10 });
  g.translate(0, 0, -d / 2);
  return g;
}

// Rolling 200 ms errors: compares each forecast with what actually happened 200 ms later.
export class ErrorTracker {
  constructor(seconds = 8) { this.max = seconds * 100; this.pending = []; this.hpf = []; this.cv = []; }
  // forecasts are made at sample index `now`; resolved once the true sample at now+20 exists
  push(now, hpfEnd, cvEnd) { this.pending.push({ at: now + 20, hpfEnd, cvEnd }); }
  resolve(sampleAt) {
    while (this.pending.length && sampleAt(this.pending[0].at)) {
      const p = this.pending.shift(), truth = sampleAt(p.at);
      this.hpf.push(angleDeg(p.hpfEnd, truth)); this.cv.push(angleDeg(p.cvEnd, truth));
      if (this.hpf.length > this.max) { this.hpf.shift(); this.cv.shift(); }
    }
  }
  mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN; }
}

export { constantVelocity };
