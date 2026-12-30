// LUMEN · The Mouth — shaders and material factories (original work)
import * as THREE from './three.module.js';

const NOISE = /* glsl */`
float h13(vec3 p){
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i + vec3(0,0,0)), h13(i + vec3(1,0,0)), f.x),
                 mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x),
                 mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p){
  float a = 0.5, s = 0.0;
  for(int i = 0; i < 4; i++){ s += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return s;
}
float ridged(vec3 p, float oct){
  float a = 0.55, s = 0.0, f = 1.0;
  for(int i = 0; i < 3; i++){
    float n = 1.0 - abs(vnoise(p * f * oct) * 2.0 - 1.0);
    s += a * n * n;
    f *= 2.11; a *= 0.5;
  }
  return s;
}
vec2 h22(vec2 p){
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float voronoiEdge(vec2 x){
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0;
  for(int j = -1; j <= 1; j++){
    for(int i = -1; i <= 1; i++){
      vec2 g = vec2(float(i), float(j));
      vec2 o = h22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if(d < d1){ d2 = d1; d1 = d; } else if(d < d2){ d2 = d; }
    }
  }
  return sqrt(d2) - sqrt(d1);
}
`;

const COMMON_VERT = /* glsl */`
uniform float uBumpAmp;
uniform float uBumpScale;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vObjPos;
${NOISE}
vec3 relief(vec3 p, vec3 n){
  if(uBumpAmp == 0.0) return p;
  float d = (vnoise(p * uBumpScale) * 0.6 + vnoise(p * uBumpScale * 2.4 + 11.0) * 0.3 - 0.45) * uBumpAmp;
  d += ridged(p, uBumpScale * 1.35) * uBumpAmp * 0.42;
  d -= ridged(p + 4.7, uBumpScale * 0.55) * uBumpAmp * 0.18;
  return p + n * d;
}
void main(){
  vec3 n0 = normalize(normal);
  vec3 lp = position;
  vec3 nn = n0;
  vec3 seed = vec3(0.0);
  #ifdef USE_INSTANCING
    seed = instanceMatrix[3].xyz * 0.37;
  #endif
  vec3 q = position + seed;
  if(uBumpAmp != 0.0){
    vec3 t1 = normalize(cross(n0, abs(n0.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 t2 = cross(n0, t1);
    float e = 0.4 / max(uBumpScale, 0.001);
    vec3 p0 = relief(q, n0);
    vec3 p1 = relief(q + t1 * e, n0);
    vec3 p2 = relief(q + t2 * e, n0);
    nn = normalize(cross(p1 - p0, p2 - p0));
    lp = position + (p0 - q);
  }
  vec4 local = vec4(lp, 1.0);
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    nn = mat3(instanceMatrix) * nn;
  #endif
  vObjPos = q;
  vec4 wp = modelMatrix * local;
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * nn);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FOG = /* glsl */`
uniform vec3 uFogColor;
uniform float uFogDensity;
vec3 applyFog(vec3 col){
  float d = length(cameraPosition - vWorldPos);
  float f = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  return mix(col, uFogColor, clamp(f, 0.0, 1.0));
}
`;

// ---------------------------------------------------------------- tissue
const TISSUE_FRAG = /* glsl */`
uniform vec3 uBase;
uniform vec3 uDeep;
uniform vec3 uRim;
uniform vec3 uGlow;
uniform float uRimPower;
uniform float uRimStrength;
uniform float uVeinStrength;
uniform float uPulse;
uniform float uTime;
uniform float uMottle;
uniform float uFold;
uniform float uSpecular;
uniform float uOpacity;
uniform float uFresnelFlip;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vObjPos;
${NOISE}
${FOG}
void main(){
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  // Inside-out surfaces (cavity walls) shade as if seen from within.
  vec3 Nf = dot(N, V) >= 0.0 ? N : -N;

  vec3 p = vObjPos;
  float m1 = fbm3(p * 2.6 + 3.1);
  float m2 = fbm3(p * 7.4 - 7.7);
  float m3 = fbm3(p * 19.0 + 21.0);

  // marbled mucosal membrane
  float marb = m1 * 0.78 + m2 * 0.18 + m3 * 0.04;

  // layered folds: domain-warped ridged noise, two scales
  vec3 warp = vec3(fbm3(p * 1.6 + 1.3), fbm3(p * 1.6 + 5.2), fbm3(p * 1.6 + 9.7)) - 0.5;
  vec3 wp = p + warp * 2.2;
  float foldBig = ridged(wp, 1.5);
  float foldFine = ridged(wp + 3.1, 2.9);
  float folds = foldBig * 0.62 + foldFine * 0.38;

  // crisp vein network on the membrane surface
  float ve = voronoiEdge(wp.xz * 1.9 + wp.y * 1.1);
  float vein = 1.0 - smoothstep(0.0, 0.13, ve);
  float ve2 = voronoiEdge(wp.yz * 3.9 + 13.0);
  vein = max(vein, 0.6 * (1.0 - smoothstep(0.0, 0.085, ve2)));
  vein *= 0.55 + 0.45 * foldBig;
  float ridge = pow(foldFine, 1.6);

  // wrapped diffuse from two soft sources
  vec3 L1 = normalize(vec3(-0.32, 0.78, 0.52));
  vec3 L2 = normalize(vec3(0.46, -0.34, 0.68));
  float d1 = clamp((dot(Nf, L1) + 0.6) / 1.6, 0.0, 1.0);
  float d2 = clamp((dot(Nf, L2) + 0.45) / 1.45, 0.0, 1.0);
  float ndv = clamp(dot(Nf, V), 0.0, 1.0);
  float shade = clamp(0.5 * d1 + 0.24 * d2 + 0.26 * ndv, 0.0, 1.0);
  shade = mix(ndv * ndv, shade, 0.72);

  vec3 keyDir = normalize(vec3(0.1, 0.93, 0.36));
  float key = clamp(dot(Nf, keyDir), 0.0, 1.0);
  float keySoft = pow(key, 1.35);

  vec3 col = mix(uDeep, uBase, smoothstep(0.16, 0.92, shade));
  col *= 0.45 + 1.05 * marb * uMottle;
  col *= 0.22 + 1.45 * keySoft;

  // fold shading: crests catch light, creases sink
  col *= mix(1.0, 0.42 + 0.95 * folds, uFold) * mix(1.0, uMottle, 0.6);
  col += mix(uDeep, uBase, 0.75) * pow(foldFine, 3.0) * 0.34 * uMottle * uFold;

  // subsurface warmth where the surface turns away
  col += mix(uDeep, uBase, 0.85) * 0.3 * pow(1.0 - ndv, 2.6) * (0.35 + 0.65 * d1);

  // wet mucosal specular
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float s1 = pow(max(dot(Nf, H1), 0.0), 46.0);
  float s2 = pow(max(dot(Nf, H2), 0.0), 18.0);
  col += mix(uBase, vec3(1.0), 0.55) * (s1 * 0.85 + s2 * 0.22) * uSpecular * (0.45 + 0.55 * m3);

  // distance falloff — the far end of the cavity sinks into darkness
  float dist = length(cameraPosition - vWorldPos);
  col *= 1.0 / (1.0 + 0.045 * dist * dist);

  // fresnel rim glow — the emerald edge that gives the cavity its depth
  col += uRim * pow(1.0 - ndv, uRimPower) * uRimStrength;

  // glowing veins
  float pulse = 0.7 + 0.3 * sin(uTime * uPulse + m1 * 6.2831);
  col += uGlow * vein * uVeinStrength * 1.35 * pulse * uFold;
  col += uGlow * ridge * uVeinStrength * 0.5 * pulse * mix(uFold, 1.0, 0.35);

  gl_FragColor = vec4(applyFog(col), uOpacity);
}
`;

export function tissueMaterial(opts = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(opts.base ?? 0x0a4b31) },
      uDeep: { value: new THREE.Color(opts.deep ?? 0x04180f) },
      uRim: { value: new THREE.Color(opts.rim ?? 0x49ffb2) },
      uGlow: { value: new THREE.Color(opts.glow ?? 0x9dffd6) },
      uRimPower: { value: opts.rimPower ?? 2.6 },
      uRimStrength: { value: opts.rimStrength ?? 0.42 },
      uVeinStrength: { value: opts.veinStrength ?? 0.16 },
      uPulse: { value: opts.pulse ?? 1.1 },
      uTime: { value: 0 },
      uMottle: { value: opts.mottle ?? 1.0 },
      uFold: { value: opts.fold ?? 1.0 },
      uSpecular: { value: opts.specular ?? 1.0 },
      uOpacity: { value: opts.opacity ?? 1.0 },
      uFogColor: { value: new THREE.Color(opts.fog ?? 0x02110b) },
      uFogDensity: { value: opts.fogDensity ?? 0.07 },
      uFresnelFlip: { value: 0 },
      uBumpAmp: { value: opts.bumpAmp ?? 0 },
      uBumpScale: { value: opts.bumpScale ?? 3.0 },
    },
    vertexShader: COMMON_VERT,
    fragmentShader: TISSUE_FRAG,
    side: opts.side ?? THREE.FrontSide,
    transparent: (opts.opacity ?? 1) < 1,
    depthWrite: opts.depthWrite ?? true,
  });
  return m;
}

// ---------------------------------------------------------------- enamel
const ENAMEL_FRAG = /* glsl */`
uniform vec3 uBase;
uniform vec3 uTip;
uniform vec3 uGum;
uniform vec3 uRim;
uniform float uTime;
uniform float uOpacity;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vObjPos;
${NOISE}
${FOG}
void main(){
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 Nf = dot(N, V) >= 0.0 ? N : -N;
  float ndv = clamp(dot(Nf, V), 0.0, 1.0);

  float grain = fbm3(vObjPos * 26.0);
  float band = smoothstep(0.0, 0.55, vObjPos.y);
  vec3 base = mix(uGum, uBase, smoothstep(0.0, 0.35, band));
  base = mix(base, uTip, smoothstep(0.5, 1.0, band));
  base *= 0.9 + 0.16 * grain;

  float keyE = clamp(dot(Nf, normalize(vec3(0.1, 0.93, 0.36))), 0.0, 1.0);
  vec3 L1 = normalize(vec3(-0.3, 0.82, 0.48));
  vec3 L2 = normalize(vec3(0.5, 0.12, 0.72));
  float d1 = clamp((dot(Nf, L1) + 0.45) / 1.45, 0.0, 1.0);
  float d2 = clamp((dot(Nf, L2) + 0.35) / 1.35, 0.0, 1.0);
  vec3 col = base * (0.08 + 0.62 * d1 + 0.14 * d2) * (0.25 + 1.15 * pow(keyE, 1.2));

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  col += vec3(1.0) * pow(max(dot(Nf, H1), 0.0), 96.0) * 0.9;
  col += uRim * pow(max(dot(Nf, H2), 0.0), 22.0) * 0.16;

  // translucent edge where the tooth thins toward the rim of the crown
  col += uRim * pow(1.0 - ndv, 3.2) * 0.3;
  gl_FragColor = vec4(applyFog(col), uOpacity);
}
`;

export function enamelMaterial(opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(opts.base ?? 0xf2fbf5) },
      uTip: { value: new THREE.Color(opts.tip ?? 0xdff6ec) },
      uGum: { value: new THREE.Color(opts.gum ?? 0xb9d6c8) },
      uRim: { value: new THREE.Color(opts.rim ?? 0x7dffd0) },
      uTime: { value: 0 },
      uOpacity: { value: opts.opacity ?? 1 },
      uFogColor: { value: new THREE.Color(opts.fog ?? 0x02110b) },
      uFogDensity: { value: opts.fogDensity ?? 0.07 },
      uBumpAmp: { value: 0 },
      uBumpScale: { value: 1 },
    },
    vertexShader: COMMON_VERT,
    fragmentShader: ENAMEL_FRAG,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------- glow
const GLOW_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uIntensity;
uniform float uPower;
uniform float uOpacity;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vObjPos;
${FOG}
void main(){
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 Nf = dot(N, V) >= 0.0 ? N : -N;
  float ndv = clamp(dot(Nf, V), 0.0, 1.0);
  float f = pow(1.0 - ndv, uPower);
  vec3 col = uColor * (f * uIntensity + 0.08);
  gl_FragColor = vec4(applyFog(col) , uOpacity * clamp(f * 1.25 + 0.12, 0.0, 1.0));
}
`;

export function glowMaterial(opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(opts.color ?? 0x7dffd0) },
      uIntensity: { value: opts.intensity ?? 1.1 },
      uPower: { value: opts.power ?? 1.9 },
      uOpacity: { value: opts.opacity ?? 1 },
      uFogColor: { value: new THREE.Color(opts.fog ?? 0x02110b) },
      uFogDensity: { value: opts.fogDensity ?? 0.07 },
      uBumpAmp: { value: 0 },
      uBumpScale: { value: 1 },
    },
    vertexShader: COMMON_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: opts.side ?? THREE.FrontSide,
  });
}

// ---------------------------------------------------------------- motes
export const MOTE_VERT = /* glsl */`
uniform float uTime;
uniform float uSize;
uniform float uScale;
uniform vec3 uBox;
attribute vec4 aSeed;
varying float vFade;
void main(){
  vec3 p = position;
  p.z = mod(p.z + uTime * (0.05 + 0.08 * aSeed.x) + uBox.z, 2.0 * uBox.z) - uBox.z;
  p.x += sin(uTime * (0.22 + aSeed.y * 0.4) + aSeed.z * 6.2831) * 0.28;
  p.y += cos(uTime * (0.18 + aSeed.z * 0.35) + aSeed.w * 6.2831) * 0.22;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.05);
  gl_PointSize = uSize * (0.45 + aSeed.w) * uScale * projectionMatrix[1][1] / dist;
  vFade = smoothstep(uBox.z, uBox.z * 0.62, abs(p.z)) * smoothstep(0.12, 0.7, dist) * (0.35 + 0.65 * aSeed.y);
}
`;

export const MOTE_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
uniform sampler2D uMap;
varying float vFade;
void main(){
  float a = texture2D(uMap, gl_PointCoord).a * vFade * uOpacity;
  if (a < 0.008) discard;
  gl_FragColor = vec4(uColor * a, a);
}
`;

// ---------------------------------------------------------------- post
export const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform float uThreshold;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float k = smoothstep(uThreshold, uThreshold + 0.55, l);
  gl_FragColor = vec4(c * k, 1.0);
}
`;

export const BLUR_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 uDir;
varying vec2 vUv;
void main(){
  vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227027;
  s += texture2D(tDiffuse, vUv + uDir * 1.3846).rgb * 0.316216;
  s += texture2D(tDiffuse, vUv - uDir * 1.3846).rgb * 0.316216;
  s += texture2D(tDiffuse, vUv + uDir * 3.2308).rgb * 0.070270;
  s += texture2D(tDiffuse, vUv - uDir * 3.2308).rgb * 0.070270;
  gl_FragColor = vec4(s, 1.0);
}
`;

export const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uExposure;
uniform float uTime;
uniform float uGrain;
uniform float uVignette;
uniform vec2 uTexel;
uniform float uWarp;
varying vec2 vUv;

vec3 aces(vec3 x){
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
void main(){
  vec2 uv = vUv;
  if (uWarp > 0.0) {
    vec2 dd = vUv - 0.5;
    float rr = dot(dd, dd);
    uv = clamp(0.5 + dd * (1.0 + uWarp * rr), vec2(0.002), vec2(0.998));
  }
  vec2 d = uv - 0.5;
  float r2 = dot(d, d);
  // gentle chromatic separation toward the frame edge, like a wide lens
  vec2 off = d * r2 * 0.0035;
  vec3 col;
  col.r = texture2D(tScene, uv + off).r;
  col.g = texture2D(tScene, uv).g;
  col.b = texture2D(tScene, uv - off).b;
  vec3 bloom = texture2D(tBloom, uv).rgb;
  col += bloom * uBloom;
  col *= uExposure;
  col = aces(col);
  col *= 1.0 - uVignette * smoothstep(0.06, 0.62, r2);
  float n = fract(sin(dot(uv * 1024.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * uGrain;
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}
`;
