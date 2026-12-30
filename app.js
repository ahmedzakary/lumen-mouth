// LUMEN · The Mouth — bootstrap, stereo renderer, post chain, input, timeline
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';
import { buildWorld } from './world.js';
import { QUAD_VERT, BRIGHT_FRAG, BLUR_FRAG, COMPOSITE_FRAG } from './shaders.js';

// ---------------------------------------------------------------- errors
const errBox = document.getElementById('err');
function fail(msg) {
  errBox.style.display = 'block';
  errBox.textContent += msg + '\n';
}
window.addEventListener('error', (e) => fail('ERR ' + (e.message || e.error) + ' @' + (e.filename || '') + ':' + (e.lineno || '')));
window.addEventListener('unhandledrejection', (e) => fail('REJ ' + (e.reason && (e.reason.stack || e.reason.message || e.reason))));

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
renderer.setClearColor(0x010806, 1);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.autoClear = false;
if (!renderer.capabilities.isWebGL2) fail('WebGL2 unavailable — this build needs WebGL2');

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0x02110b);
scene.fog = new THREE.FogExp2(0x010a06, 0.06);

const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const camera = new THREE.PerspectiveCamera(82, 1, 0.04, 90);
const camR = camera.clone();
camera.position.set(0, 1.62, -0.65);
camR.position.copy(camera.position);

const world = buildWorld(scene);

// ---------------------------------------------------------------- post chain
const quadGeo = new THREE.PlaneGeometry(2, 2);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quadScene = new THREE.Scene();
const quad = new THREE.Mesh(quadGeo, null);
quad.frustumCulled = false;
quadScene.add(quad);

function makeRT(w, h) {
  return new THREE.WebGLRenderTarget(Math.max(2, Math.floor(w)), Math.max(2, Math.floor(h)), {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  });
}

const brightMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, uThreshold: { value: 0.42 } },
  vertexShader: QUAD_VERT, fragmentShader: BRIGHT_FRAG, depthTest: false, depthWrite: false,
});
const blurMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } },
  vertexShader: QUAD_VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false,
});
const compMat = new THREE.ShaderMaterial({
  uniforms: {
    tScene: { value: null },
    tBloom: { value: null },
    uBloom: { value: 1.25 },
    uExposure: { value: 1.05 },
    uTime: { value: 0 },
    uGrain: { value: 0.018 },
    uVignette: { value: 0.62 },
    uTexel: { value: new THREE.Vector2() },
    uWarp: { value: 0.0 },
  },
  vertexShader: QUAD_VERT, fragmentShader: COMPOSITE_FRAG, depthTest: false, depthWrite: false,
});

let rtSceneL = makeRT(2, 2);
let rtSceneR = makeRT(2, 2);
let rtBloomA = makeRT(2, 2);
let rtBloomB = makeRT(2, 2);

let W = 2, H = 2, eyeW = 1, stereo = false;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.floor(window.innerWidth * dpr);
  const ch = Math.floor(window.innerHeight * dpr);
  // keep the total pixel budget sane on phones
  const budget = 2_600_000;
  const scale = Math.min(1, Math.sqrt(budget / Math.max(1, cw * ch)));
  W = Math.max(2, Math.floor(cw * scale));
  H = Math.max(2, Math.floor(ch * scale));
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  eyeW = stereo ? Math.floor(W / 2) : W;

  const aspect = eyeW / H;
  for (const cam of [camera, camR]) { cam.aspect = aspect; cam.updateProjectionMatrix(); }

  rtSceneL.dispose(); rtSceneR.dispose(); rtBloomA.dispose(); rtBloomB.dispose();
  rtSceneL = makeRT(eyeW, H);
  rtSceneR = makeRT(eyeW, H);
  const bw = Math.max(2, Math.floor(eyeW / 2)), bh = Math.max(2, Math.floor(H / 2));
  rtBloomA = makeRT(bw, bh);
  rtBloomB = makeRT(bw, bh);
  compMat.uniforms.uTexel.value.set(1 / eyeW, 1 / H);
}

function drawQuad(mat, target) {
  quad.material = mat;
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(quadScene, quadCam);
}

function bloomPass(srcTex, srcW, srcH) {
  brightMat.uniforms.tDiffuse.value = srcTex;
  drawQuad(brightMat, rtBloomA);
  const bw = rtBloomA.width, bh = rtBloomA.height;
  blurMat.uniforms.tDiffuse.value = rtBloomA.texture;
  blurMat.uniforms.uDir.value.set(1.4 / bw, 0);
  drawQuad(blurMat, rtBloomB);
  blurMat.uniforms.tDiffuse.value = rtBloomB.texture;
  blurMat.uniforms.uDir.value.set(0, 1.4 / bh);
  drawQuad(blurMat, rtBloomA);
  return rtBloomA.texture;
}

function compositeEye(sceneTex, bloomTex, x0, w) {
  compMat.uniforms.tScene.value = sceneTex;
  compMat.uniforms.tBloom.value = bloomTex;
  quad.material = compMat;
  renderer.setRenderTarget(null);
  renderer.setScissorTest(true);
  renderer.setViewport(x0, 0, w, H);
  renderer.setScissor(x0, 0, w, H);
  renderer.clear();
  renderer.render(quadScene, quadCam);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
}

// ---------------------------------------------------------------- stereo cameras
const EYE = 0.22;          // half eye separation in scene units (comfort-tuned, not anatomical)
const CONVERGE = 3.2;      // convergence plane sits on the food, so the subject reads at screen depth

function updateStereo(offset, cam) {
  // cameras are children of the rig, so the rig's pose drives the viewpoint
  cam.quaternion.identity();
  cam.position.set(offset, 0, 0);
  cam.updateMatrixWorld(true);
  // off-axis lens shift so the eyes converge at CONVERGE
  cam.projectionMatrix.elements[8] = -cam.projectionMatrix.elements[0] * offset / CONVERGE;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

// ---------------------------------------------------------------- rig / input
const rig = new THREE.Object3D();
rig.position.set(0, 1.62, -0.65);
scene.add(rig);
rig.add(camera, camR);
camera.position.set(0, 0, 0);
camera.quaternion.identity();
camR.position.set(0, 0, 0);
camR.quaternion.identity();

let yaw = 0, pitch = 0;
let tYaw = 0, tPitch = 0;
const LIMIT_Y = 1.15, LIMIT_P = 0.72;

let gyroOn = false, gyroReady = false;
const gyroQ = new THREE.Quaternion();
const gyroCal = new THREE.Quaternion();
let gyroCalibrated = false;

function onOrient(e) {
  if (e.alpha == null) return;
  const alpha = THREE.MathUtils.degToRad(e.alpha);
  const beta = THREE.MathUtils.degToRad(e.beta || 0);
  const gamma = THREE.MathUtils.degToRad(e.gamma || 0);
  const orient = THREE.MathUtils.degToRad(window.screen.orientation ? window.screen.orientation.angle : (window.orientation || 0));
  const zee = new THREE.Vector3(0, 0, 1);
  const euler = new THREE.Euler();
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
  euler.set(beta, alpha, -gamma, 'YXZ');
  gyroQ.setFromEuler(euler);
  gyroQ.multiply(q1);
  gyroQ.multiply(q0.setFromAxisAngle(zee, -orient));
  // horizon lock: keep yaw and pitch, drop the roll the phone reports
  const he = new THREE.Euler().setFromQuaternion(gyroQ, 'YXZ');
  he.z = 0;
  gyroQ.setFromEuler(he);
  if (!gyroCalibrated) {
    gyroCal.set(0, 0, 0, 1).multiply(gyroQ).invert();
    gyroCalibrated = true;
  }
  gyroReady = true;
}

function enableGyro() {
  if (typeof DeviceOrientationEvent === 'undefined') return false;
  const attach = () => {
    window.addEventListener('deviceorientation', onOrient, true);
    gyroOn = true;
  };
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().then((r) => { if (r === 'granted') attach(); }).catch(() => {});
    return true;
  }
  attach();
  return true;
}

let dragging = false, lastX = 0, lastY = 0, downX = 0, downY = 0, downT = 0, moved = 0;

canvas.addEventListener('pointerdown', (e) => {
  dragging = true; moved = 0;
  lastX = downX = e.clientX; lastY = downY = e.clientY; downT = performance.now();
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  moved += Math.abs(dx) + Math.abs(dy);
  tYaw -= dx * 0.0032;
  tPitch -= dy * 0.0032;
  tYaw = Math.max(-LIMIT_Y, Math.min(LIMIT_Y, tYaw));
  tPitch = Math.max(-LIMIT_P, Math.min(LIMIT_P, tPitch));
});
canvas.addEventListener('pointerup', (e) => {
  dragging = false;
  const dt = performance.now() - downT;
  if (moved < 8 && dt < 320) {
    document.body.classList.toggle('hideui');
  }
});

// ---------------------------------------------------------------- UI
const capEl = document.getElementById('cap');
const capT = document.getElementById('capT');
const capB = document.getElementById('capB');
const bStereo = document.getElementById('bStereo');
const bNext = document.getElementById('bNext');
const bPause = document.getElementById('bPause');
const bReplay = document.getElementById('bReplay');
const bHide = document.getElementById('bHide');
const gate = document.getElementById('gate');
const fade = document.getElementById('fade');

let paused = false, time = 0, started = false, outroShown = false;

const SCRIPT = [
  { at: 0.0, t: 'The Mouth', b: 'Digestion starts with the first bite.' },
  { at: 2.4, t: 'Chewing', b: 'Incisors cut and molars grind. Smaller pieces give enzymes far more surface to work on.' },
  { at: 6.4, t: 'Saliva', b: 'Salivary amylase starts breaking starch into shorter chains while you chew.' },
  { at: 9.4, t: 'The bolus', b: 'The tongue gathers the food into a soft ball and pushes it to the back of the mouth.' },
  { at: 12.4, t: 'Swallowing', b: 'The soft palate lifts, the epiglottis closes the airway, and the bolus drops into the oesophagus.' },
];
let lastCap = -1;

function setCaption(i) {
  if (i === lastCap) return;
  lastCap = i;
  capEl.classList.remove('on');
  setTimeout(() => {
    capT.textContent = SCRIPT[i].t;
    capB.textContent = SCRIPT[i].b;
    capEl.classList.add('on');
  }, 220);
}

function setStereo(on) {
  stereo = on;
  compMat.uniforms.uWarp.value = on ? 0.05 : 0.0;
  document.body.classList.toggle('stereo', on);
  bStereo.classList.toggle('on', on);
  const src = document.querySelector('#hud .in');
  const dst = document.getElementById('hudR');
  if (dst && !dst.dataset.filled) {
    dst.dataset.filled = '1';
    dst.appendChild(src.cloneNode(true));
  }
  resize();
}

bStereo.addEventListener('click', () => setStereo(!stereo));
const bVR = document.getElementById('bVR');
if (bVR) bVR.addEventListener('click', enterVR);
bHide.addEventListener('click', () => document.body.classList.add('hideui'));
bPause.addEventListener('click', () => {
  paused = !paused;
  bPause.innerHTML = paused
    ? '<svg viewBox="0 0 24 24"><path d="M7 4.5l12 7.5-12 7.5z"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>';
});
bReplay.addEventListener('click', () => { time = 0; lastCap = -1; outroShown = false; document.getElementById('outro')?.remove(); });
bNext.addEventListener('click', () => nextStation());

document.addEventListener('keydown', (e) => {
  if (e.key === 'n' || e.key === 'N') nextStation();
  if (e.key === 'r' || e.key === 'R') { time = 0; lastCap = -1; }
  if (e.key === 's' || e.key === 'S') setStereo(!stereo);
  if (e.key === ' ') { e.preventDefault(); bPause.click(); }
});

function nextStation() {
  if (outroShown) return;
  outroShown = true;
  fade.classList.remove('clear');
  setTimeout(() => {
    const d = document.createElement('div');
    d.id = 'outro';
    d.style.cssText = 'position:fixed;inset:0;z-index:12;display:grid;place-items:center;text-align:center;padding:24px;background:#010806';
    d.innerHTML = `
      <div style="max-width:440px">
        <div style="font-size:10.5px;letter-spacing:.3em;text-transform:uppercase;color:#8dffd0;opacity:.8">Station 03 / 08</div>
        <h2 style="margin:12px 0 0;font-size:32px;letter-spacing:-.01em">The Oesophagus</h2>
        <p style="margin:12px 0 0;font-size:13px;line-height:1.6;color:rgba(210,245,232,.6)">
          Not built in this preview. The mouth is the station rebuilt to the reference's finish — if it holds up, the rest follow the same way.
        </p>
        <button id="backMouth" style="margin-top:24px;padding:12px 20px;border-radius:999px;border:1px solid rgba(141,255,208,.45);background:rgba(6,40,28,.7);color:#e9fff7;font-size:11.5px;letter-spacing:.16em;text-transform:uppercase;cursor:pointer">Back to the mouth</button>
      </div>`;
    document.body.appendChild(d);
    fade.classList.add('clear');
    d.querySelector('#backMouth').addEventListener('click', () => {
      d.remove();
      time = 0; lastCap = -1; outroShown = false;
    });
  }, 700);
}

document.getElementById('go').addEventListener('click', () => {
  started = true;
  gate.classList.add('gone');
  setTimeout(() => gate.remove(), 700);
  fade.classList.add('clear');
  // nudge the page so mobile Chrome drops its toolbar
  window.scrollTo(0, 1);
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') enableGyro();
  else enableGyro();
  capEl.classList.add('on');
});

// ---------------------------------------------------------------- camera path
const lookTarget = new THREE.Vector3(0, 1.30, -5.0);
const tmpV = new THREE.Vector3();

function updateCamera(t, dt, still) {
  // base position drifts forward through the mouth, then follows the swallow
  const intro = Math.min(1, t / 3.2);
  const push = 0.42 * ease(intro);
  const swallowPush = 1.5 * smoothstep(11.4, 14.2, t);
  const z = -0.65 - push * 0.6 - swallowPush;
  const bob = still ? 0 : Math.sin(t * 0.9) * 0.012 + Math.sin(t * 2.1) * 0.004;
  const chewBob = world.state.jaw * 0.05;

  rig.position.set(still ? 0 : 0.03 * Math.sin(t * 0.37), 1.62 + bob + (still ? 0 : chewBob), z);

  // drag / gyro orientation, composed
  const dragQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  if (gyroOn && gyroReady) {
    const q = new THREE.Quaternion().copy(gyroCal).multiply(gyroQ);
    // gentle recentre so the scene stays in front of the viewer
    rig.quaternion.copy(q).multiply(dragQ);
  } else {
    rig.quaternion.copy(dragQ);
  }
  // a touch of downward tilt toward the food
  const tilt = still ? 0 : -0.12 + 0.06 * smoothstep(9.5, 12.5, t);
  rig.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0)));
}


// ---------------------------------------------------------------- VR entry
let xrSession = null, xrMode = false;
const vrClock = new THREE.Clock();

function hideHud(on) { document.body.classList.toggle('vr', on); }

async function enterVR() {
  // iOS: the orientation permission call has to happen inside the tap
  let gyroPromise = null;
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    try { gyroPromise = DeviceOrientationEvent.requestPermission(); } catch (e) { gyroPromise = null; }
  }
  const el = document.documentElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  } catch (e) {}
  try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) {}
  try {
    if (gyroPromise) {
      const r = await gyroPromise;
      if (r === 'granted' && !gyroOn) { window.addEventListener('deviceorientation', onOrient, true); gyroOn = true; }
    } else if (!gyroOn && typeof DeviceOrientationEvent !== 'undefined') {
      window.addEventListener('deviceorientation', onOrient, true);
      gyroOn = true;
    }
  } catch (e) {}
  let xrOK = false;
  try { xrOK = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')); } catch (e) { xrOK = false; }
  if (xrOK) { try { await startXR(); return; } catch (e) { fail('XR ' + (e.message || e)); } }
  // fallback: orientation stereo for a phone in a headset
  setStereo(true);
  hideHud(true);
}

async function startXR() {
  const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  await renderer.xr.setSession(session);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = true;
  xrSession = session;
  xrMode = true;
  hideHud(true);
  vrClock.start();
  renderer.setAnimationLoop(xrFrame);
  session.addEventListener('end', () => {
    xrMode = false; xrSession = null;
    renderer.setAnimationLoop(null);
    renderer.xr.enabled = false;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = false;
    hideHud(false);
    requestAnimationFrame(frame);
  });
}

function xrFrame() {
  const dt = Math.min(0.05, vrClock.getDelta());
  if (started && !paused && !outroShown) time += dt;
  updateCamera(time, dt, true);
  world.update(time, dt);
  const idx = SCRIPT.findIndex((s, i) => time >= s.at && (i === SCRIPT.length - 1 || time < SCRIPT[i + 1].at));
  if (idx >= 0) setCaption(idx);
  rig.updateMatrixWorld(true);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- loop
let last = performance.now();
let fps = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fps = fps * 0.9 + (1 / Math.max(dt, 0.0001)) * 0.1;

  if (started && !paused && !outroShown) time += dt;
  if (started) {
    // smooth the look input
    yaw += (tYaw - yaw) * Math.min(1, dt * 12);
    pitch += (tPitch - pitch) * Math.min(1, dt * 12);
    updateCamera(time, dt);
    world.update(time, dt);

    const idx = SCRIPT.findIndex((s, i) => time >= s.at && (i === SCRIPT.length - 1 || time < SCRIPT[i + 1].at));
    if (idx >= 0) setCaption(idx);
  }

  rig.updateMatrixWorld(true);
  updateStereo(-EYE, camera);
  updateStereo(EYE, camR);

  // left eye
  renderer.setRenderTarget(rtSceneL);
  renderer.setViewport(0, 0, eyeW, H);
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.render(scene, camera);
  const bloomL = bloomPass(rtSceneL.texture, eyeW, H);
  compMat.uniforms.uTime.value = now * 0.001;
  compositeEye(rtSceneL.texture, bloomL, 0, eyeW);

  if (stereo) {
    renderer.setRenderTarget(rtSceneR);
    renderer.setViewport(0, 0, eyeW, H);
    renderer.clear();
    renderer.render(scene, camR);
    const bloomR = bloomPass(rtSceneR.texture, eyeW, H);
    compositeEye(rtSceneR.texture, bloomR, eyeW, W - eyeW);
  }

  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot
resize();
window.addEventListener('resize', resize);
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && !xrMode) { hideHud(false); setStereo(false); }
});
window.addEventListener('orientationchange', () => setTimeout(resize, 250));
world.update(0, 0);
requestAnimationFrame(frame);

// expose a little state for the screenshot pass
window.__lumen = {
  get t() { return time; }, set t(v) { time = v; },
  setStereo, enableGyro, enterVR, world, renderer, scene, stereoOn: () => stereo, xrOn: () => xrMode, gyroOn: () => gyroOn,
};
