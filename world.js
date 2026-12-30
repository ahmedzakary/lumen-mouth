// LUMEN · The Mouth — scene construction (original geometry, no third-party assets)
import * as THREE from './three.module.js';
import { tissueMaterial, enamelMaterial, glowMaterial, MOTE_VERT, MOTE_FRAG } from './shaders.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ helpers
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grid(nu, nv, fn, { closeU = false } = {}) {
  const cols = closeU ? nu : nu + 1;
  const rows = nv + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  const idx = [];
  const v = new THREE.Vector3();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      fn(i / nu, j / nv, v);
      const k = (j * cols + i) * 3;
      pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z;
      const u2 = (j * cols + i) * 2;
      uv[u2] = i / nu; uv[u2 + 1] = j / nv;
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * cols + i;
      const b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function sweep(curvePts, profileFn, radial) {
  const n = curvePts.length;
  const pos = new Float32Array(n * (radial + 1) * 3);
  const uv = new Float32Array(n * (radial + 1) * 2);
  const idx = [];
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (let j = 0; j < n; j++) {
    const p = curvePts[j];
    const pa = curvePts[Math.max(0, j - 1)];
    const pb = curvePts[Math.min(n - 1, j + 1)];
    T.subVectors(pb, pa).normalize();
    N.crossVectors(up, T);
    if (N.lengthSq() < 1e-6) N.set(1, 0, 0);
    N.normalize();
    B.crossVectors(T, N).normalize();
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * TAU;
      const [rx, ry] = profileFn(j / (n - 1), a);
      const px = p.x + N.x * Math.cos(a) * rx + B.x * Math.sin(a) * ry;
      const py = p.y + N.y * Math.cos(a) * rx + B.y * Math.sin(a) * ry;
      const pz = p.z + N.z * Math.cos(a) * rx + B.z * Math.sin(a) * ry;
      const k = (j * (radial + 1) + i) * 3;
      pos[k] = px; pos[k + 1] = py; pos[k + 2] = pz;
      const u2 = (j * (radial + 1) + i) * 2;
      uv[u2] = i / radial; uv[u2 + 1] = j / (n - 1);
    }
  }
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * (radial + 1) + i;
      const b = a + 1, c = a + radial + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ layout
const MOUTH = {
  front: 2.9,
  back: -9.6,
  archZ: -0.55,   // front of the dental arch
  archRX: 1.95,    // dental arch half width
  archRZ: 2.45,   // dental arch depth
  upperY: 2.32,   // upper gum line
  lowerY: 0.38,   // lower gum line
  occl: 1.35,     // where the crowns meet
  camZ: -0.65,
  camY: 1.50,
};

function cavityProfile(t) {
  const z = lerp(MOUTH.front, MOUTH.back, t);
  const w = lerp(3.15, 1.05, smooth(0.1, 1.0, t));
  const h = lerp(1.46, 0.72, smooth(0.16, 1.0, t));
  const cy = lerp(1.35, 1.12, smooth(0.2, 1.0, t));
  return { z, w, h, cy };
}

function buildCavity() {
  const g = grid(120, 88, (u, v, out) => {
    const a = u * TAU;
    const p = cavityProfile(v);
    const cx = Math.cos(a), sy = Math.sin(a);
    const squash = 1 - 0.2 * Math.pow(Math.abs(cx), 3);
    const fold = 1 + 0.085 * Math.sin(a * 5 + v * 6.5) + 0.045 * Math.sin(a * 11 - v * 13) + 0.018 * Math.sin(a * 23 + v * 27);
    out.set(cx * p.w * squash * fold, p.cy + sy * p.h * fold, p.z + 0.16 * Math.sin(a * 3 + v * 5));
    return out;
  }, { closeU: true });
  const m = tissueMaterial({
    base: 0x04351f, deep: 0x010805, rim: 0x4dffb0, glow: 0x9dffd6,
    rimStrength: 0.22, rimPower: 3.0, veinStrength: 0.016, specular: 1.45, side: THREE.DoubleSide,
    bumpAmp: 0.26, bumpScale: 1.15, fogDensity: 0.088, mottle: 0.9,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'cavity';
  return mesh;
}

// ------------------------------------------------------------------ palate
function palatePoint(u, v) {
  const z = lerp(2.45, -7.3, v);
  const halfW = lerp(2.9, 0.85, smooth(0.05, 1.0, v));
  const x = u * halfW;
  let y = 2.52 - 0.4 * u * u;
  y -= 0.5 * smooth(0.6, 1.0, v);
  const rug = Math.pow(0.5 + 0.5 * Math.cos(v * 46.0 - 1.4), 3.0);
  y += 0.085 * rug * Math.exp(-Math.pow((v - 0.26) / 0.2, 2)) * (0.4 + 0.6 * (1 - Math.abs(u)));
  y -= 0.05 * Math.exp(-Math.pow(u * 7.0, 2)) * smooth(0.05, 0.5, v);
  y += 0.018 * Math.sin(u * 12 + v * 15) + 0.01 * Math.sin(u * 25 - v * 8);
  y -= 0.12 * Math.pow(Math.abs(u), 6);
  return { x, y, z };
}

function buildPalate() {
  const g = grid(80, 76, (u, v, out) => {
    const p = palatePoint(u * 2 - 1, v);
    out.set(p.x, p.y, p.z);
    return out;
  });
  const m = tissueMaterial({
    base: 0x053b24, deep: 0x020c08, rim: 0x5cffbe, glow: 0x9dffd6,
    rimStrength: 0.34, rimPower: 2.5, veinStrength: 0.16, specular: 1.05, side: THREE.DoubleSide,
    bumpAmp: 0.09, bumpScale: 3.4,
  });
  return new THREE.Mesh(g, m);
}

function buildUvula() {
  const grp = new THREE.Group();
  const body = grid(30, 28, (u, v, out) => {
    const a = u * TAU;
    const t = v;
    const r = (0.15 + 0.24 * Math.sin(Math.PI * Math.pow(t, 0.6))) * (1 - 0.4 * t);
    out.set(Math.cos(a) * r * (1 + 0.1 * Math.sin(t * 9)), -t * 1.35, Math.sin(a) * r * 0.85);
    return out;
  }, { closeU: true });
  const m = tissueMaterial({
    base: 0x0a5a3c, deep: 0x03170e, rim: 0x63ffc4, glow: 0xa6ffdc,
    rimStrength: 0.5, rimPower: 2.2, veinStrength: 0.18, specular: 1.2, side: THREE.DoubleSide,
    bumpAmp: 0.02, bumpScale: 8.0,
  });
  const mesh = new THREE.Mesh(body, m);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), glowMaterial({ color: 0x7dffd0, intensity: 0.45, power: 2.4, opacity: 0.45 }));
  glow.position.set(0, -1.22, 0);
  grp.add(mesh, glow);
  grp.position.set(0, 2.06, -6.2);
  return grp;
}

// ------------------------------------------------------------------ tongue
function tonguePoint(u, v) {
  const z = lerp(0.62, -5.35, v);
  const halfW = lerp(0.9, 1.78, smooth(0.0, 0.55, v)) * (1 - 0.18 * smooth(0.85, 1, v));
  const x = u * halfW;
  const dome = Math.pow(Math.max(0, 1 - u * u * 0.9), 0.72);
  let y = -0.06 + (0.32 + 0.18 * smooth(0.1, 0.85, v)) * dome;
  y -= 0.085 * Math.exp(-Math.pow(u * 5.0, 2)) * smooth(0.05, 0.35, v);
  y += 0.028 * Math.sin(u * 14 + v * 9) + 0.018 * Math.sin(u * 29 - v * 15);
  y -= 0.14 * smooth(0.86, 1.0, v);
  return { x, y, z };
}

function buildTongue() {
  const g = grid(84, 70, (u, v, out) => {
    const p = tonguePoint(u * 2 - 1, v);
    out.set(p.x, p.y, p.z);
    return out;
  });
  const m = tissueMaterial({
    base: 0x063d27, deep: 0x02110a, rim: 0x62ffc4, glow: 0xa8ffdd,
    rimStrength: 0.4, rimPower: 2.5, veinStrength: 0.18, specular: 1.25, side: THREE.DoubleSide,
    bumpAmp: 0.07, bumpScale: 10.0, fold: 0.15, fogDensity: 0.075,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'tongue';
  return mesh;
}

function buildPapillae(group) {
  const rand = mulberry(9137);
  const geo = new THREE.SphereGeometry(1, 10, 8);
  const mat = tissueMaterial({
    base: 0x116b47, deep: 0x052516, rim: 0x74ffcf, glow: 0xb6ffe4,
    rimStrength: 0.55, rimPower: 2.0, veinStrength: 0.06, specular: 1.5, fold: 0.18,
  });
  const N = 300;
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const u = (rand() * 2 - 1) * 0.86;
    const v = 0.04 + Math.pow(rand(), 0.8) * 0.7;
    const p = tonguePoint(u, v);
    const r = 0.011 + rand() * 0.014;
    pos.set(p.x, p.y + r * 0.3, p.z);
    scl.set(r, r * (0.7 + rand() * 0.5), r);
    q.setFromEuler(new THREE.Euler(rand() * 0.4, rand() * TAU, rand() * 0.4));
    m4.compose(pos, q, scl);
    mesh.setMatrixAt(i, m4);
  }
  const bigGeo = new THREE.TorusGeometry(1, 0.38, 8, 18);
  const bigMat = tissueMaterial({
    base: 0x177a54, deep: 0x062a1b, rim: 0x7dffd0, glow: 0xb6ffe4,
    rimStrength: 0.6, rimPower: 2.0, veinStrength: 0.05, specular: 1.4, fold: 0.12,
  });
  const big = new THREE.InstancedMesh(bigGeo, bigMat, 9);
  for (let i = 0; i < 9; i++) {
    const side = i % 2 ? 1 : -1;
    const u = side * (0.3 + Math.floor(i / 2) * 0.15);
    const v = 0.7 + (i % 3) * 0.04;
    const p = tonguePoint(u, v);
    pos.set(p.x, p.y + 0.004, p.z);
    scl.set(0.062, 0.062, 0.062);
    q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    m4.compose(pos, q, scl);
    big.setMatrixAt(i, m4);
  }
  group.add(mesh, big);
}

// ------------------------------------------------------------------ teeth
// crown geometry normalised: base at y=0 (gum), tip at y=1, half width ~0.42, half depth ~0.32
function crownGeometry(kind) {
  const M = 30, N = 22;
  const e = kind === 3 ? 3.0 : kind === 2 ? 2.6 : 2.2;
  const cuspAmp = kind === 3 ? 0.17 : kind === 2 ? 0.125 : kind === 1 ? 0.05 : 0.012;
  const cuspN = kind === 3 ? 4 : 2;

  const wProf = (y) => {
    if (kind === 0) return 0.36 * (0.74 + 0.3 * smooth(0.1, 0.9, y)) * (1 - 0.05 * smooth(0.86, 1, y));
    if (kind === 1) return 0.34 * (0.8 + 0.24 * smooth(0.1, 0.8, y)) * (1 - 0.5 * Math.pow(y, 1.5));
    if (kind === 2) return 0.38 * (0.8 + 0.22 * smooth(0.1, 0.9, y));
    return 0.4 * (0.84 + 0.18 * smooth(0.1, 0.9, y));
  };
  const dProf = (y) => {
    if (kind === 0) return 0.26 * (0.8 + 0.25 * smooth(0.1, 0.9, y));
    if (kind === 1) return 0.33 * (0.82 + 0.2 * smooth(0.1, 0.8, y)) * (1 - 0.45 * Math.pow(y, 1.5));
    if (kind === 2) return 0.4 * (0.82 + 0.2 * smooth(0.1, 0.9, y));
    return 0.44 * (0.86 + 0.16 * smooth(0.1, 0.9, y));
  };

  const pos = [];
  const idx = [];
  for (let j = 0; j <= N; j++) {
    const y = j / N;
    const w = wProf(y), d = dProf(y);
    for (let i = 0; i < M; i++) {
      const th = (i / M) * TAU;
      const c = Math.cos(th), sn = Math.sin(th);
      const px = Math.sign(c) * Math.pow(Math.abs(c), 2 / e);
      const pz = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e);
      let yy = y;
      if (j === N) {
        // occlusal rim: lobes for premolars and molars
        yy += cuspAmp * Math.pow(Math.max(0, Math.cos(th * cuspN / 2)), 1.4) * 1.0;
        yy -= cuspAmp * 0.45 * Math.pow(Math.max(0, -Math.cos(th * cuspN / 2)), 1.2);
      }
      pos.push(px * w, yy, pz * d);
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < M; i++) {
      const a = j * M + i, b = j * M + ((i + 1) % M);
      const c2 = (j + 1) * M + i, d2 = (j + 1) * M + ((i + 1) % M);
      idx.push(a, c2, b, b, c2, d2);
    }
  }
  // occlusal cap (slightly domed inward for a fossa)
  const capTop = pos.length / 3;
  pos.push(0, 1 - (cuspAmp > 0 ? 0.05 : 0.01), 0);
  for (let i = 0; i < M; i++) {
    idx.push(capTop, ((N) * M) + ((i + 1) % M), N * M + i);
  }
  // root base cap
  const capBot = pos.length / 3;
  pos.push(0, -0.12, 0);
  for (let i = 0; i < M; i++) {
    idx.push(capBot, i, ((i + 1) % M));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// [angleDeg, kind, widthScale, heightScale]
const TOOTH_LAYOUT = [
  [3, 0, 0.9, 1.0], [13, 0, 0.8, 0.92], [26, 1, 0.84, 1.05],
  [40, 2, 0.88, 0.85], [56, 3, 0.95, 0.8], [72, 3, 0.92, 0.76],
];

function archPoint(a, r = 0) {
  return {
    x: Math.sin(a) * (MOUTH.archRX + r),
    z: MOUTH.archZ - (1 - Math.cos(a)) * (MOUTH.archRZ + r),
  };
}

function toothPlacements(upper) {
  const out = [];
  for (const [deg, kind, ws, hs] of TOOTH_LAYOUT) {
    for (const side of [-1, 1]) {
      const a = THREE.MathUtils.degToRad(deg) * side;
      const p = archPoint(a);
      out.push({ x: p.x, z: p.z, a, kind, ws, hs, side });
    }
  }
  return out;
}

function buildTeeth(group, upper) {
  const mat = enamelMaterial({ base: 0xf4fff9, tip: 0xe8fff6, gum: 0x9dbfae, rim: 0x8affd6 });
  const geos = [0, 1, 2, 3].map((k) => crownGeometry(k));
  const buckets = [[], [], [], []];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const rand = mulberry(upper ? 4471 : 8823);
  const crownH = MOUTH.upperY - MOUTH.occl;   // 0.97
  for (const t of toothPlacements(upper)) {
    const wob = 0.96 + rand() * 0.08;
    const h = crownH * t.hs * 0.9;
    const w = crownH * t.ws * 0.9;
    p.set(t.x, upper ? MOUTH.upperY + 0.06 : MOUTH.lowerY - 0.06, t.z);
    // upper crowns hang down, lower crowns point up; both lean slightly inward
    const flip = upper ? Math.PI : 0;
    q.setFromEuler(new THREE.Euler(flip + (upper ? -0.06 : 0.06), -t.a * 0.5, 0, 'YXZ'));
    s.set(w * wob, h, w * wob);
    m4.compose(p, q, s);
    buckets[t.kind].push(m4.clone());
  }
  buckets.forEach((mats, k) => {
    if (!mats.length) return;
    const im = new THREE.InstancedMesh(geos[k], mat, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.frustumCulled = false;
    group.add(im);
  });
}

function buildGums(group, upper) {
  const pts = [];
  const N = 54;
  for (let i = 0; i <= N; i++) {
    const a = lerp(-1.38, 1.38, i / N);
    const p = archPoint(a, 0.02);
    const y = upper ? MOUTH.upperY + 0.16 : MOUTH.lowerY - 0.16;
    pts.push(new THREE.Vector3(p.x, y, p.z));
  }
  const g = sweep(pts, (t, ang) => {
    const scallop = 1 + 0.05 * Math.sin(t * 60);
    return [0.33 * scallop, 0.27 * scallop];
  }, 20);
  const m = tissueMaterial({
    base: 0x073b26, deep: 0x02110a, rim: 0x4dffb0, glow: 0x96ffd2,
    rimStrength: 0.5, rimPower: 2.2, veinStrength: 0.12, specular: 1.5, side: THREE.DoubleSide,
    bumpAmp: 0.03, bumpScale: 7.0, fold: 0.35, fogDensity: 0.07,
  });
  group.add(new THREE.Mesh(g, m));
}

// ------------------------------------------------------------------ throat
function buildThroat() {
  const g = grid(60, 50, (u, v, out) => {
    const a = u * TAU;
    const z = lerp(-4.2, -9.4, v);
    const r = lerp(1.4, 0.5, smooth(0.0, 1.0, v));
    const rings = 1 + 0.06 * Math.sin(v * 30.0);
    out.set(Math.cos(a) * r * rings, 1.1 + Math.sin(a) * r * 0.9 * rings, z);
    return out;
  }, { closeU: true });
  const m = tissueMaterial({
    base: 0x052e1f, deep: 0x010806, rim: 0x3dffa4, glow: 0x8affd0,
    rimStrength: 0.3, rimPower: 2.6, veinStrength: 0.12, specular: 0.85, side: THREE.DoubleSide,
    bumpAmp: 0.09, bumpScale: 3.0,
  });
  return new THREE.Mesh(g, m);
}

function buildShafts() {
  const grp = new THREE.Group();
  const mat = glowMaterial({ color: 0x8affd0, intensity: 0.3, power: 1.3, opacity: 0.2, side: THREE.DoubleSide });
  for (const [x, z, r, h, rot] of [[-1.1, -2.2, 1.0, 4.2, 0.16], [1.35, -3.4, 0.8, 3.4, -0.22]]) {
    const geo = new THREE.CylinderGeometry(0.1, r, h, 20, 1, true);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, 2.4 + h * 0.1, z);
    m.rotation.z = rot;
    m.renderOrder = 4;
    grp.add(m);
  }
  return grp;
}

function buildThroatGlow() {
  const grp = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.9, 40),
    new THREE.MeshBasicMaterial({ color: 0x9dffd6, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  disc.position.set(0, 1.08, -9.0);
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.8, 20, 16),
    glowMaterial({ color: 0x54ffb6, intensity: 1.2, power: 1.6, opacity: 0.5 })
  );
  shell.position.set(0, 1.1, -8.7);
  grp.add(disc, shell);
  return grp;
}

// ------------------------------------------------------------------ food
function foodMaterial(color, rough = 0.62) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.0 });
}

function makeFood() {
  const rand = mulberry(20260130);
  const grp = new THREE.Group();
  const items = [];
  const types = [
    { n: 46, geo: new THREE.SphereGeometry(1, 10, 8), mat: foodMaterial(0xf3e6c8, 0.5),
      size: [0.105, 0.062, 0.072], color: [0xf7ecd2, 0xe8d9b6, 0xfff3dc] },
    { n: 24, geo: new THREE.SphereGeometry(1, 10, 8), mat: foodMaterial(0x6b4227, 0.55),
      size: [0.108, 0.052, 0.098], color: [0x6b4227, 0x54331d, 0x7d5030] },
    { n: 18, geo: new THREE.TorusGeometry(1, 0.42, 8, 14, Math.PI * 1.2), mat: foodMaterial(0xe0a94f, 0.6),
      size: [0.12, 0.12, 0.12], color: [0xe0a94f, 0xd09a3f, 0xefb95d] },
    { n: 14, geo: new THREE.IcosahedronGeometry(1, 1), mat: foodMaterial(0xa8321f, 0.45),
      size: [0.115, 0.098, 0.11], color: [0xa8321f, 0x8f2717, 0xc0402a] },
  ];
  for (const t of types) {
    const im = new THREE.InstancedMesh(t.geo, t.mat, t.n);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < t.n; i++) {
      col.setHex(t.color[Math.floor(rand() * t.color.length)]);
      im.setColorAt(i, col);
      const side = rand() < 0.5 ? -1 : 1;
      const spread = Math.pow(rand(), 0.85);
      items.push({
        im, i,
        home: new THREE.Vector3(
          side * (0.18 + spread * 1.42) + (rand() - 0.5) * 0.22,
          1.02 + rand() * 0.72,
          -2.15 - rand() * 1.25
        ),
        size: t.size,
        rot: new THREE.Euler(rand() * TAU, rand() * TAU, rand() * TAU),
        spin: new THREE.Vector3((rand() - 0.5) * 1.8, (rand() - 0.5) * 1.8, (rand() - 0.5) * 1.8),
        phase: rand() * TAU,
      });
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    grp.add(im);
  }
  return { group: grp, items };
}

// ------------------------------------------------------------------ saliva
function buildSaliva() {
  const grp = new THREE.Group();
  const rand = mulberry(556);
  const strandMat = glowMaterial({ color: 0xa9ffe0, intensity: 0.9, power: 1.6, opacity: 0.28 });
  for (let i = 0; i < 0; i++) {
    const x = (rand() * 2 - 1) * 1.5;
    const z = -2.2 - rand() * 1.2;
    const top = palatePoint(clamp(x / 2.3, -0.95, 0.95), clamp((2.45 - z) / 9.75, 0, 1));
    const yTop = top.y - 0.03;
    const yBot = tonguePoint(clamp(x / 1.6, -0.95, 0.95), clamp((0.62 - z) / 5.97, 0, 1)).y + 0.02;
    const pts = [];
    const seg = 10;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      pts.push(new THREE.Vector3(
        x + Math.sin(t * 3 + i) * 0.025,
        lerp(yTop, yBot, t) + Math.sin(t * Math.PI) * 0.02,
        z + Math.cos(t * 2 + i) * 0.025
      ));
    }
    const g = sweep(pts, (t) => [0.007 + 0.005 * Math.sin(t * Math.PI), 0.007], 6);
    const m = new THREE.Mesh(g, strandMat);
    grp.add(m);
  }
  const dropGeo = new THREE.SphereGeometry(1, 8, 6);
  const dropMat = glowMaterial({ color: 0xd6fff0, intensity: 1.1, power: 1.4, opacity: 0.42 });
  const drops = new THREE.InstancedMesh(dropGeo, dropMat, 46);
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drops.frustumCulled = false;
  grp.add(drops);
  return { group: grp, drops, count: 46 };
}

// ------------------------------------------------------------------ motes
function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.7, 'rgba(255,255,255,0.08)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

function buildMotes() {
  const n = 560;
  const box = new THREE.Vector3(3.0, 1.9, 6.4);
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 4);
  const rand = mulberry(31337);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (rand() * 2 - 1) * box.x;
    pos[i * 3 + 1] = 1.3 + (rand() * 2 - 1) * box.y;
    pos[i * 3 + 2] = -2.8 + (rand() * 2 - 1) * box.z;
    seed[i * 4] = rand(); seed[i * 4 + 1] = rand(); seed[i * 4 + 2] = rand(); seed[i * 4 + 3] = rand();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSize: { value: 0.045 }, uScale: { value: 700 },
      uBox: { value: box }, uColor: { value: new THREE.Color(0x9dffd6) },
      uOpacity: { value: 0.45 }, uMap: { value: dotTexture() },
    },
    vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 6;
  return p;
}

// ------------------------------------------------------------------ labels
function labelSprite(text) {
  const pad = 26;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = '600 34px -apple-system, "Segoe UI", Inter, Roboto, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  c.width = w; c.height = 84;
  const g = c.getContext('2d');
  g.font = font;
  g.textBaseline = 'middle';
  const r = 42;
  g.beginPath();
  g.moveTo(r, 6); g.lineTo(w - r, 6); g.quadraticCurveTo(w - 6, 6, w - 6, r);
  g.lineTo(w - 6, 42); g.quadraticCurveTo(w - 6, 78, w - r, 78);
  g.lineTo(r, 78); g.quadraticCurveTo(6, 78, 6, 42);
  g.lineTo(6, r); g.quadraticCurveTo(6, 6, r, 6);
  g.closePath();
  g.fillStyle = 'rgba(2,18,13,0.55)';
  g.fill();
  g.strokeStyle = 'rgba(141,255,208,0.3)';
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = 'rgba(206,255,235,0.95)';
  g.fillText(text, pad, 44);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(w * 0.0026, 84 * 0.0026, 1);
  sp.renderOrder = 10;
  return sp;
}

// ------------------------------------------------------------------ build
export function buildWorld(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const cavity = buildCavity();
  const palate = buildPalate();
  const uvula = buildUvula();
  const tongue = buildTongue();
  const tongueGroup = new THREE.Group();
  tongueGroup.add(tongue);
  buildPapillae(tongueGroup);

  const upper = new THREE.Group();
  const lower = new THREE.Group();
  buildTeeth(upper, true);
  buildTeeth(lower, false);
  buildGums(upper, true);
  buildGums(lower, false);
  lower.add(tongueGroup);

  const throat = buildThroat();
  const throatGlow = buildThroatGlow();
  const shafts = buildShafts();
  const food = makeFood();
  const saliva = buildSaliva();
  const motes = buildMotes();

  root.add(cavity, palate, uvula, upper, lower, throat, throatGlow, food.group, saliva.group, motes);

  const key = new THREE.PointLight(0xdfffe9, 26, 24, 2);
  key.position.set(-1.0, 3.2, 1.6);
  const rim = new THREE.PointLight(0x53ffb0, 20, 22, 2);
  rim.position.set(1.8, 0.7, -4.6);
  const fill = new THREE.AmbientLight(0x2a7f5c, 1.6);
  root.add(key, rim, fill);

  const labels = {
    teeth: labelSprite('INCISORS'),
    palate: labelSprite('PALATE'),
    tongue: labelSprite('TONGUE'),
    saliva: labelSprite('SALIVA'),
    bolus: labelSprite('BOLUS'),
  };
  labels.teeth.position.set(-1.05, 1.72, -2.3);
  labels.palate.position.set(0.15, 2.05, -3.1);
  labels.tongue.position.set(1.05, 0.72, -2.1);
  labels.saliva.position.set(-0.95, 1.42, -3.2);
  labels.bolus.position.set(0, 1.62, -4.4);
  Object.values(labels).forEach((l) => root.add(l));

  const bolusMat = tissueMaterial({
    base: 0xa87c45, deep: 0x5c3a1a, rim: 0xffe0a8, glow: 0xffd9a0,
    rimStrength: 0.35, rimPower: 2.2, veinStrength: 0.12, specular: 0.9,
  });
  const bolus = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 26), bolusMat);
  bolus.scale.setScalar(0.001);
  bolus.position.set(0, 1.3, -4.1);
  root.add(bolus);

  const state = { jaw: 0, bolusR: 0, t: 0 };

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();

  function update(t) {
    state.t = t;

    // ---- chewing
    const chewWindow = smooth(2.0, 2.9, t) * (1 - smooth(8.4, 9.4, t));
    const phase = (t - 2.2) * 2.6;
    state.jaw = (0.5 - 0.5 * Math.cos(phase)) * chewWindow;
    lower.position.y = -state.jaw * 0.5;
    lower.rotation.x = state.jaw * 0.07;
    tongueGroup.position.y = state.jaw * 0.05;

    // ---- food
    const crush = smooth(2.6, 8.0, t);
    const gather = smooth(8.3, 10.9, t);
    for (const it of food.items) {
      const bob = Math.sin(t * 1.2 + it.phase) * 0.03;
      const tumble = t * 0.4 + it.phase;
      const shrink = lerp(1, 0.42, crush);
      v3.set(
        it.home.x * (1 - gather * 0.9) + Math.sin(tumble) * 0.04 * (1 - crush),
        (it.home.y - state.jaw * 0.16 + bob) * (1 - gather * 0.5) + 1.26 * gather,
        it.home.z * (1 - gather * 0.66) + (-4.1) * gather
      );
      q.setFromEuler(new THREE.Euler(
        it.rot.x + tumble * it.spin.x * 0.25,
        it.rot.y + tumble * it.spin.y * 0.25,
        it.rot.z + tumble * it.spin.z * 0.25
      ));
      const k = Math.max(0.0001, shrink * (1 - gather));
      s3.set(it.size[0] * k, it.size[1] * k, it.size[2] * k);
      m4.compose(v3, q, s3);
      it.im.setMatrixAt(it.i, m4);
    }
    food.items.forEach((it) => { it.im.instanceMatrix.needsUpdate = true; });
    food.group.visible = gather < 0.985;

    // ---- bolus
    const bIn = smooth(8.7, 10.3, t);
    const bOut = smooth(11.5, 12.6, t);
    const br = 0.4 * bIn * (1 - bOut);
    state.bolusR = br;
    bolus.scale.setScalar(Math.max(0.0001, br * (1 + 0.03 * Math.sin(t * 4.0))));
    bolus.position.set(0, 1.3 - bOut * 0.08, -4.1 - smooth(10.1, 12.8, t) * 3.0);
    bolus.visible = br > 0.004;

    // ---- saliva droplets
    const { drops, count } = saliva;
    drops.material.uniforms.uOpacity.value = 0.7 * (1 - smooth(9.2, 11.2, t));
    for (let i = 0; i < count; i++) {
      const seedA = (i * 0.6180339887) % 1;
      const seedB = (i * 0.7548776662) % 1;
      const ph = ((t * (0.3 + seedA * 0.35) + seedA * 7.3) % 1);
      const y = lerp(2.1 - seedB * 0.3, 0.7 + seedA * 0.25, ph * ph);
      const sc = 0.009 + 0.007 * seedA;
      v3.set((seedA * 2 - 1) * 1.95, y, -1.6 - seedB * 2.8);
      s3.set(sc, sc * 1.5, sc);
      m4.compose(v3, q.identity(), s3);
      drops.setMatrixAt(i, m4);
    }
    drops.instanceMatrix.needsUpdate = true;

    motes.material.uniforms.uTime.value = t;

    const setL = (spr, a) => { spr.material.opacity = a; };
    setL(labels.teeth, 0.95 * smooth(2.4, 3.2, t) * (1 - smooth(6.2, 7.0, t)));
    setL(labels.palate, 0.95 * smooth(4.4, 5.2, t) * (1 - smooth(7.6, 8.4, t)));
    setL(labels.tongue, 0.95 * smooth(5.4, 6.2, t) * (1 - smooth(8.2, 9.0, t)));
    setL(labels.saliva, 0.95 * smooth(6.4, 7.2, t) * (1 - smooth(9.0, 9.8, t)));
    setL(labels.bolus, 0.95 * smooth(9.4, 10.2, t) * (1 - smooth(12.4, 13.2, t)));

    uvula.rotation.z = Math.sin(t * 0.7) * 0.05;
    uvula.rotation.x = Math.sin(t * 0.53 + 1.2) * 0.04;

    root.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const mm of mats) if (mm.uniforms && mm.uniforms.uTime) mm.uniforms.uTime.value = t;
    });
  }

  return { root, update, state, labels, bolus, lower, upper, tongueGroup, food, cavity, palate, throat, MOUTH };
}
