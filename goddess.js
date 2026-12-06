// 莲华元君 · 程序化精雕 3D 神女（带骨骼层级，可做动作）
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';

const V3 = THREE.Vector3, TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lin = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
const ss = (a, b, x) => { const t = lin(a, b, x); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const easeIO = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const NOISE3 = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm3(vec3 p){float f=0.0,a=0.5;for(int i=0;i<4;i++){f+=a*snoise(p);p*=2.03;a*=0.5;}return f;}
vec3 hash33(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return fract(sin(p)*43758.5453123);}
float voronoiEdge(vec3 x){
  vec3 p=floor(x); vec3 f=fract(x); float d1=8.0,d2=8.0;
  for(int k=-1;k<=1;k++)for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec3 b=vec3(float(i),float(j),float(k)); vec3 r=b+hash33(p+b)-f; float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;} }
  return sqrt(d2)-sqrt(d1);
}`;

/* ---------------- 着色器 ---------------- */
const VS = /* glsl */`
attribute float aSway;
uniform float uTime, uSway, uWind, uReveal;
uniform mat4 uInvRoot;
varying vec3 vWP; varying vec3 vN; varying vec3 vLP; varying vec3 vSP;
void main(){
  vLP = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  if(uSway > 0.5){
    float s = aSway * (0.18 + 0.82 * uWind * uReveal);
    wp.x += sin(uTime * 0.95 + s * 4.5 + wp.y * 0.02) * s * 9.0;
    wp.z += cos(uTime * 0.75 + s * 3.8 + wp.x * 0.02) * s * 8.0;
    wp.y += sin(uTime * 1.15 + s * 5.2) * s * 2.5;
  }
  vWP = wp.xyz;
  vSP = (uInvRoot * wp).xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FS = /* glsl */`
uniform float uTime, uCrack, uReveal, uDivine, uFlash, uHover, uPart, uHead, uStoneOnly, uEye;
uniform vec3 uSunDir, uSunCol, uSkyCol, uGroundCol, uRimCol, uFogCol; uniform float uFogDensity;
varying vec3 vWP; varying vec3 vN; varying vec3 vLP; varying vec3 vSP;
${NOISE3}
vec3 applyFog(vec3 col, vec3 wp){ float d=length(wp-cameraPosition); float f=1.0-exp(-uFogDensity*uFogDensity*d*d); return mix(col,uFogCol,clamp(f,0.0,1.0)); }
float revealField(vec3 p){
  float d = clamp(length(p - vec3(0.0, 112.0, 8.0)) / 138.0, 0.0, 1.0);
  float w = 0.5 + 0.5 * sin(p.x * 0.14 + p.y * 0.08) * sin(p.y * 0.12 - p.z * 0.16);
  return d * 0.82 + w * 0.18;
}
vec3 face(vec3 skin, vec3 lp, vec3 N){
  if(lp.z < 1.2) return skin;
  float ax = abs(lp.x), y = lp.y;
  float cheek = exp(-(pow((ax - 2.30) / 1.35, 2.0) + pow((y + 0.85) / 1.25, 2.0)));
  float eyeRouge = exp(-(pow((ax - 2.95) / 0.92, 2.0) + pow((y - 0.52) / 0.55, 2.0)));
  float lidShadow = exp(-(pow((ax - 2.05) / 1.15, 2.0) + pow((y - 0.6) / 0.38, 2.0)));
  skin = mix(skin, vec3(0.80, 0.52, 0.50), cheek * 0.14 + eyeRouge * 0.26 + lidShadow * 0.2);
  float nostril = exp(-(pow((ax - 0.52) / 0.22, 2.0) + pow((y + 1.48) / 0.16, 2.0)));
  skin *= 1.0 - nostril * 0.22;
  float lipWave = -2.22 - 0.10 * cos(clamp(lp.x * 2.5, -3.14, 3.14));
  float uLip = exp(-(pow(lp.x / 1.15, 2.0) + pow((y - lipWave) / 0.2, 2.0)));
  float lLip = exp(-(pow(lp.x / 1.0, 2.0) + pow((y + 2.6) / 0.26, 2.0)));
  float lipAmt = clamp(uLip * 0.9 + lLip, 0.0, 1.0) * smoothstep(1.42, 0.80, ax);
  skin = mix(skin, mix(vec3(0.72, 0.34, 0.34), vec3(0.62, 0.24, 0.25), uLip), lipAmt * 0.85);
  float seam = exp(-pow((y + 2.41 + 0.05 * cos(lp.x * 2.2)) / 0.048, 2.0)) * smoothstep(1.25, 0.35, ax);
  skin *= 1.0 - seam * 0.4;
  float bx = ax - 0.78;
  float browCurve = 1.36 + 0.24 * sin(clamp(bx / 2.65, 0.0, 1.0) * 2.15) + 0.04 * bx;
  float browW = 0.13 * (1.0 - 0.62 * clamp(bx / 2.85, 0.0, 1.0));
  float brow = smoothstep(browW + 0.055, browW * 0.2, abs(y - browCurve)) * smoothstep(-0.08, 0.32, bx) * smoothstep(2.95, 2.15, bx);
  skin = mix(skin, vec3(0.55, 0.55, 0.58), brow * 0.8);   // 银眉
  float ex = ax - 1.92; float ey = y - (0.32 + 0.065 * ex);
  float ux = clamp(ex / 1.08, -1.0, 1.0);
  float yTop = mix(-0.02, 0.4, uEye) * cos(ux * 1.48);
  float yBot = -0.3 * cos(ux * 1.48) * mix(0.15, 1.0, uEye);
  float inX = step(abs(ex), 1.07);
  float open = smoothstep(0.03, -0.015, ey - yTop) * smoothstep(-0.03, 0.015, ey - yBot) * inX * smoothstep(0.05, 0.25, uEye);
  if(open > 0.001){
    float lidAO = smoothstep(yTop + 0.04, yTop - 0.34, ey);
    vec3 sclera = vec3(0.78, 0.79, 0.82) * (0.5 + 0.5 * lidAO);
    vec2 ic = vec2(ex + 0.03, ey - 0.06);
    float ir = length(ic); float irisMask = smoothstep(0.46, 0.40, ir);
    float ang = atan(ic.y, ic.x);
    float fibers = 0.5 + 0.5 * sin(ang * 32.0 + snoise(vec3(ic * 16.0, 1.0)) * 2.0);
    vec3 iris = mix(vec3(0.08, 0.22, 0.18), vec3(0.42, 0.72, 0.55), fibers * 0.6 + smoothstep(0.45, 0.12, ir) * 0.5);
    iris *= (0.45 + 0.7 * smoothstep(0.46, 0.2, ir)) * (0.65 + 0.35 * lidAO);
    iris = mix(iris, vec3(0.02), smoothstep(0.17, 0.12, ir));
    iris += vec3(1.0) * smoothstep(0.08, 0.02, length(ic - vec2(-0.13, 0.11)));
    iris += vec3(0.35, 1.0, 0.7) * smoothstep(0.4, 0.15, ir) * uDivine * 0.5;
    skin = mix(skin, mix(sclera, iris, irisMask), open);
  }
  float lash = exp(-pow((ey - yTop) / 0.07, 2.0)) * smoothstep(-1.08, -0.80, ex) * smoothstep(1.32, 0.88, ex);
  float wing = exp(-pow((ey - 0.04 * (ex - 0.95) - (yTop - 0.4) * 0.5) / 0.05, 2.0)) * smoothstep(0.84, 1.02, ex) * smoothstep(1.42, 1.04, ex);
  skin = mix(skin, vec3(0.08, 0.07, 0.08), clamp(lash * 0.9 + wing * 0.8, 0.0, 1.0));
  return skin;
}
void main(){
  vec3 N = normalize(vN); if(!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWP);
  vec3 L = normalize(uSunDir);
  float ndl = max(dot(N, L), 0.0);
  float wrap = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0);
  float hemi = N.y * 0.5 + 0.5;
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  vec3 sp = vSP;
  // 1) 青苍古石
  float n1 = fbm3(sp * 0.048), n2 = snoise(sp * 0.38);
  vec3 stone = vec3(0.30, 0.35, 0.35) * (0.78 + 0.38 * n1) + 0.03 * n2;
  float patina = smoothstep(0.32, 0.88, N.y * 0.65 + n1 * 0.75);
  stone = mix(stone, vec3(0.20, 0.33, 0.30), patina * 0.5);
  stone *= 1.0 - smoothstep(0.28, 0.88, snoise(vec3(sp.x * 0.09, sp.y * 0.01, sp.z * 0.09))) * 0.22;
  float ao = clamp(0.55 + 0.45 * hemi + n1 * 0.14, 0.0, 1.0);
  vec3 col = stone * (uSunCol * ndl * 0.95 + mix(uGroundCol, uSkyCol, hemi) * 0.95) * ao;
  col += uRimCol * fres * 0.35 + vec3(0.55, 0.95, 0.82) * fres * uHover * 0.8;
  // 2) 裂纹与真身显露
  float g = revealField(sp) + snoise(sp * 0.085) * 0.045;
  float thr = uReveal * 1.24 - 0.12;
  float m = 0.0, edge = 0.0, crack = 0.0;
  if(uStoneOnly < 0.5){
    m = smoothstep(thr + 0.008, thr - 0.008, g);
    edge = smoothstep(thr + 0.055, thr, g) * (1.0 - m) * step(0.0001, uReveal) * step(uReveal, 0.9999);
    if(uCrack > 0.001 && m < 0.999){
      float e = voronoiEdge(sp * 0.08 + vec3(snoise(sp * 0.04)) * 0.45);
      float e2 = voronoiEdge(sp * 0.24 + 2.7);
      float spread = smoothstep(uCrack * 1.18, uCrack * 1.18 - 0.14, g);
      crack = clamp((1.0 - smoothstep(0.0, 0.048, e)) + (1.0 - smoothstep(0.0, 0.032, e2)) * 0.5 * smoothstep(0.35, 1.0, uCrack), 0.0, 1.0) * spread;
    }
  }
  col = mix(col, col * 0.28, crack);
  vec3 gold = vec3(1.0, 0.76, 0.36), jade = vec3(0.28, 0.95, 0.62);
  vec3 seamGlow = mix(gold, jade, 0.35 + 0.35 * sin(g * 16.0 - uTime * 3.0));
  vec3 emiss = seamGlow * crack * 1.9 * (0.78 + 0.22 * sin(uTime * 5.5 + g * 18.0)) * (1.0 - m) + gold * edge * 3.0 + vec3(1.0, 0.95, 0.82) * edge * edge * 2.0;
  // 3) 真身材质
  if(m > 0.001){
    vec3 H = normalize(L + V);
    vec3 amb = mix(uGroundCol, uSkyCol, hemi);
    vec3 dcol;
    if(uPart < 1.5){            // 玉肌
      vec3 skin = vec3(0.90, 0.80, 0.76);
      if(uHead > 0.5) skin = face(skin, vLP, N);
      dcol = skin * (uSunCol * (0.22 + 0.62 * ndl + 0.16 * wrap) + amb * 0.5) + vec3(0.85, 0.4, 0.35) * pow(wrap, 2.0) * (1.0 - ndl) * 0.16;
      dcol += vec3(0.9, 0.95, 1.0) * pow(max(dot(N, H), 0.0), 32.0) * 0.08 + vec3(0.6, 0.95, 0.85) * fres * (0.12 + 0.16 * uDivine);
    } else if(uPart < 2.5){     // 银灰上古神袍 + 暗金蟠螭云纹 + 碧色星点
      float grad = clamp((sp.y - 28.0) / 100.0, 0.0, 1.0);
      vec3 silk = mix(vec3(0.42, 0.44, 0.46), vec3(0.70, 0.71, 0.74), grad);
      float f1 = fbm3(sp * vec3(0.16, 0.10, 0.16));
      float fil = smoothstep(0.43, 0.48, abs(fract(f1 * 5.0) - 0.5));
      float vine = smoothstep(0.95, 0.995, abs(sin(sp.y * 0.55 + sin(sp.x * 0.5 + sp.z * 0.5) * 2.2)));
      float pat = clamp(fil * 0.9 + vine * 0.6, 0.0, 1.0);
      silk = mix(silk, vec3(0.78, 0.62, 0.34), pat * 0.7);
      vec3 light = uSunCol * (0.24 + 0.6 * wrap) + amb * 0.55;
      float sheen = pow(1.0 - abs(dot(N, V)), 2.6);
      dcol = silk * light + vec3(0.9, 0.86, 0.75) * sheen * (0.2 + 0.14 * uDivine);
      vec3 cell = floor(sp * 1.4); vec3 hh = hash33(cell);
      float spark = step(0.975, hh.x) * smoothstep(0.22, 0.0, length(fract(sp * 1.4) - 0.5)) * (0.5 + 0.5 * sin(uTime * (2.0 + hh.y * 4.0) + hh.z * 40.0));
      dcol += jade * spark * (0.4 + 1.6 * uDivine) + gold * pat * pow(max(dot(N, H), 0.0), 20.0) * 0.6;
      dcol += mix(jade, gold, 0.6) * fres * (0.1 + 0.18 * uDivine);
    } else if(uPart < 3.5){     // 鎏金镂空
      float scroll = sin(abs(vLP.x) * 2.4 + sin(vLP.y * 1.4) * 1.8) * cos(vLP.y * 1.8 - cos(abs(vLP.x) * 1.9) * 1.4);
      float relief = smoothstep(-0.2, 0.65, scroll);
      vec3 baseG = mix(vec3(0.55, 0.40, 0.18), vec3(0.92, 0.76, 0.44), relief * 0.75 + 0.25);
      dcol = baseG * (uSunCol * (0.3 + 0.66 * wrap) + vec3(0.16, 0.12, 0.07)) + vec3(1.05, 0.92, 0.65) * pow(max(dot(N, H), 0.0), 40.0) * (0.55 + 0.35 * relief);
      dcol += gold * fres * (0.25 + 0.3 * uDivine);
    } else if(uPart < 4.5){     // 银白长发
      float strand = sin(sp.x * 3.6 + sp.z * 3.2 + snoise(sp * vec3(0.4, 0.06, 0.4)) * 4.0) * 0.5 + 0.5;
      vec3 hair = mix(vec3(0.62, 0.64, 0.67), vec3(0.90, 0.91, 0.93), 0.35 + 0.55 * strand);
      float aniso = pow(1.0 - abs(dot(N, H)), 8.0);
      dcol = hair * (uSunCol * (0.32 + 0.52 * wrap) + amb * 0.55) + vec3(1.0) * (1.0 - aniso) * pow(max(dot(N, H), 0.0), 18.0) * 0.25;
      dcol += vec3(0.8, 0.9, 0.95) * fres * 0.28;
    } else if(uPart < 5.5){     // 古绿玉
      float vein = snoise(sp * 0.22 - vec3(0.0, uTime * 1.2, 0.0)) * 0.5 + 0.5;
      float flow = sin(dot(sp, vec3(0.08, 0.11, 0.08)) - uTime * 6.0) * 0.5 + 0.5;
      vec3 jd = mix(vec3(0.03, 0.30, 0.17), vec3(0.14, 0.70, 0.42), 0.35 + 0.65 * vein);
      dcol = jd * (0.45 + 0.65 * wrap) + vec3(0.2, 0.9, 0.55) * (0.15 + 0.35 * flow * uDivine);
      dcol += vec3(0.8, 1.0, 0.9) * pow(max(dot(N, H), 0.0), 52.0) * 0.6 + gold * fres * 0.3;
    } else {                    // 万灵金莲
      float rib = pow(abs(sin(atan(sp.x, sp.z) * 18.0)), 6.0);
      float hGrad = clamp((sp.y - 10.0) / 20.0, 0.0, 1.0);
      vec3 petal = mix(vec3(0.5, 0.3, 0.1), vec3(0.95, 0.74, 0.34), hGrad * 0.72 + rib * 0.28);
      dcol = petal * (0.4 + 0.6 * wrap) + gold * (rib * 0.2 + fres * 0.35) * (0.3 + 0.4 * uDivine);
      dcol += vec3(1.0, 0.85, 0.5) * smoothstep(0.6, 1.0, hGrad) * 0.12 * uDivine;
    }
    dcol *= 0.74 * (1.0 + uFlash * 0.3);
    col = mix(col, dcol, m);
  }
  col += emiss;
  col = applyFog(col, vWP);
  gl_FragColor = vec4(col, 1.0);
}`;

/* ---------------- 几何工具 ---------------- */
const lathe = (pts, segs = 72, ps = 0, pl = TAU) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs, ps, pl);
function foldify(g, topY, span, amp, zs = 0.84, freq = 11, sweep = 0) {
  const pos = g.attributes.position, v = new V3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ang = Math.atan2(v.x, v.z), k = clamp((topY - v.y) / span, 0, 1);
    const fold = (Math.sin(ang * freq + k * 1.6) + Math.sin(ang * 6 + 1.1) * 0.55 + Math.sin(ang * 19 + 0.3) * 0.22) * k * k * amp;
    const r = Math.hypot(v.x, v.z) || 1e-4, nr = r + fold;
    pos.setXYZ(i, v.x * nr / r + sweep * k * k, v.y, v.z * nr / r * zs - Math.abs(sweep) * 0.35 * k * k);
  }
  g.computeVertexNormals(); return g;
}
function addSway(g, fn) { const p = g.attributes.position, a = new Float32Array(p.count); for (let i = 0; i < p.count; i++) a[i] = fn(p.getX(i), p.getY(i), p.getZ(i)); g.setAttribute('aSway', new THREE.BufferAttribute(a, 1)); return g; }
function ribbonGeo(points, width, segs = 140, swayFn = t => t, taper = t => 1, normalHint = null) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new V3(...p)), false, 'centripetal');
  const pos = [], sway = [], idx = [], rad = new V3(), side = new V3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), T = curve.getTangentAt(t);
    if (normalHint) rad.copy(normalHint); else { rad.set(p.x, 0, p.z); if (rad.lengthSq() < 1e-3) rad.set(0, 0, 1); rad.normalize(); }
    side.crossVectors(T, rad); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize();
    const w = width * taper(t) * 0.5;
    pos.push(p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
    const s = swayFn(t); sway.push(s, s);
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function tubeCurve(points, r0, r1, segs = 36, radSegs = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new V3(...p)));
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), r = lerp(r0, r1, t), N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radSegs; j++) { const a = j / radSegs * TAU, c = Math.cos(a), s = Math.sin(a); pos.push(p.x + (N.x * c + B.x * s) * r, p.y + (N.y * c + B.y * s) * r, p.z + (N.z * c + B.z * s) * r); }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radSegs; j++) { const a = i * (radSegs + 1) + j, b = a + 1, c = a + radSegs + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function petalGeo(len = 18, wid = 7.2, curl = 0.32) {
  const nu = 14, nv = 20, pos = [], idx = [];
  for (let side = 0; side < 2; side++) {
    const base = pos.length / 3, th = side ? -0.45 : 0.45;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1, v = j / nv;
      const w = Math.sin(Math.pow(v, 0.72) * Math.PI) * (1 - 0.18 * v * v);
      const cup = (1 - u * u) * 1.45 * Math.sin(v * Math.PI) - Math.abs(u) * 0.35;
      pos.push(u * wid * 0.5 * w, v * len * 0.38 + Math.pow(v, 2.2) * len * curl, v * len * 0.92 - cup + th * (1 - v * 0.7));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; if (side === 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function headGeo() {
  const nu = 104, nv = 84, pos = [], idx = [];
  const rx = 5.35, ry = 6.35, rz = 5.95;
  for (let j = 0; j <= nv; j++) {
    const th = j / nv * Math.PI, sy = Math.cos(th), sr = Math.sin(th);
    for (let i = 0; i <= nu; i++) {
      const ph = (i / nu - 0.5) * TAU;
      let x = Math.sin(ph) * sr * rx, y = sy * ry, z = Math.cos(ph) * sr * rz;
      x *= 1.0 - 0.29 * ss(0.10, -0.90, sy);
      if (z > 0) z *= 1.0 - 0.11 * ss(-0.32, -0.92, sy);
      if (Math.cos(ph) > 0.05) {
        const front = ss(0.05, 0.45, Math.cos(ph)), ax = Math.abs(x); let dz = 0;
        dz += 0.28 * Math.exp(-(Math.pow(x / 3.4, 2) + Math.pow((y - 2.4) / 2.0, 2)));
        dz += 0.30 * Math.exp(-(Math.pow((ax - 2.15) / 1.45, 2) + Math.pow((y + 0.45) / 1.45, 2)));
        dz += 0.30 * Math.exp(-(Math.pow(x / 1.65, 2) + Math.pow((y + 4.15) / 1.25, 2)));
        dz -= 0.07 * Math.exp(-(Math.pow(x / 1.35, 2) + Math.pow((y + 3.1) / 0.42, 2)));
        const browY = 1.36 + 0.24 * Math.sin(clamp((ax - 0.78) / 2.6, 0, 1) * 2.15);
        dz += 0.15 * Math.exp(-(Math.pow((ax - 1.95) / 1.45, 2) + Math.pow((y - browY) / 0.36, 2)));
        const ey = 0.32 + 0.065 * (ax - 1.92);
        dz -= 0.15 * Math.exp(-(Math.pow((ax - 1.92) / 1.12, 2) + Math.pow((y - ey) / 0.68, 2)));
        dz += 0.22 * Math.exp(-(Math.pow((ax - 1.90) / 0.92, 2) + Math.pow((y - ey) / 0.44, 2)));
        const bridgeW = 0.48 + 0.22 * ss(0.8, -1.3, y);
        dz += 0.72 * Math.exp(-Math.pow(x / bridgeW, 2)) * Math.exp(-Math.pow((y + 0.42) / 1.35, 2));
        dz += 0.64 * Math.exp(-(Math.pow(x / 0.56, 2) + Math.pow((y + 1.32) / 0.48, 2)));
        dz += 0.20 * Math.exp(-(Math.pow((ax - 0.54) / 0.30, 2) + Math.pow((y + 1.46) / 0.28, 2)));
        const lipWave = -2.22 - 0.09 * Math.cos(clamp(x * 2.5, -3.14, 3.14));
        dz += 0.30 * Math.exp(-(Math.pow(x / 1.15, 2) + Math.pow((y - lipWave) / 0.23, 2)));
        dz += 0.34 * Math.exp(-(Math.pow(x / 0.98, 2) + Math.pow((y + 2.62) / 0.27, 2)));
        dz -= 0.10 * Math.exp(-(Math.pow(x / 1.10, 2) + Math.pow((y + 2.41) / 0.07, 2)));
        z += dz * front;
      }
      pos.push(x, y, z);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function torsoGeo() {
  const nu = 72, nv = 56, pos = [], idx = [];
  const yMin = 86, yMax = 126.5;
  for (let j = 0; j <= nv; j++) {
    const y = lerp(yMin, yMax, j / nv);
    let rx, rz;
    if (y < 97) { const k = (97 - y) / 11; rx = 6.9 + 3.6 * k * k; rz = 5.1 + 2.8 * k * k; }
    else if (y < 120) { const k = (y - 97) / 23; rx = 6.9 + 4.6 * Math.sin(k * 1.35); rz = 5.1 + 2.3 * Math.sin(k * 1.45); }
    else { const k = (y - 120) / 6.5; rx = lerp(11.3, 4.1, easeIO(k)); rz = lerp(6.8, 3.8, easeIO(k)); }
    for (let i = 0; i <= nu; i++) {
      const a = i / nu * TAU, sx = Math.sin(a), cz = Math.cos(a);
      let x = sx * rx, z = cz * rz;
      if (cz > 0) z += Math.exp(-(Math.pow((Math.abs(x) - 3.6) / 3.3, 2) + Math.pow((y - 112.0) / 5.4, 2))) * 3.0 * cz;
      pos.push(x, y, z);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// 宽大垂坠广袖（沿前臂，袖口宽阔下垂）
function sleeveGeo() {
  const nu = 18, nv = 26, pos = [], sw = [], idx = [];
  for (const s of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const close = 1 - 0.9 * ss(0.86, 1.0, v);
      const x = s * (3.0 + 5.0 * Math.sin(v * Math.PI * 0.85) + 1.1 * Math.sin(u * 10 + v * 5)) * close;
      const y = 2 - u * 26 - v * v * 10 + Math.sin(v * 6 + u * 3) * 0.8;
      const z = -1 - v * 46 * Math.pow(u, 0.45) + Math.sin(u * Math.PI) * 2.8 * v;
      pos.push(x, y, z); sw.push(v * v * 0.8);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

/* =====================================================================
   组装
   ===================================================================== */
export function buildGoddess({ uniforms, scale = 1.42 }) {
  const root = new THREE.Group(); root.scale.setScalar(scale);
  const uInvRoot = { value: new THREE.Matrix4() };
  const U = { ...uniforms, uInvRoot, uEye: { value: 0 } };
  const mat = (part, o = {}) => {
    const u = { ...U, uPart: { value: part }, uSway: { value: o.sway ? 1 : 0 }, uHead: { value: o.head ? 1 : 0 }, uStoneOnly: { value: o.stone ? 1 : 0 } };
    if (o.stone) { u.uCrack = { value: 0 }; u.uReveal = { value: 0 }; }
    return new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide });
  };
  const M = { skin: mat(1), head: mat(1, { head: true }), silk: mat(2), sway: mat(2, { sway: true }), gold: mat(3), goldSway: mat(3, { sway: true }), hair: mat(4), hsway: mat(4, { sway: true }), jade: mat(5), jsway: mat(5, { sway: true }), lotus: mat(6), ped: mat(1, { stone: true }) };
  const meshes = [], samples = [];
  const mk = (geo, m, parent, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], sample = true, order = 'XYZ') => {
    if (!geo.attributes.aSway) addSway(geo, () => 0);
    const o = new THREE.Mesh(geo, m); o.position.set(...p); o.rotation.order = order; o.rotation.set(...r); o.scale.set(...s);
    o.frustumCulled = false; parent.add(o); meshes.push(o); if (sample) samples.push(o); return o;
  };

  // ---- 莲台（静止）
  mk(new THREE.CylinderGeometry(62, 68, 5, 8), M.ped, root, [0, 2.5, 0], [0, Math.PI / 8, 0], [1, 1, 1], false);
  mk(new THREE.CylinderGeometry(50, 56, 5, 8), M.ped, root, [0, 7.5, 0], [0, Math.PI / 8, 0], [1, 1, 1], false);
  mk(new THREE.CylinderGeometry(38, 43, 4, 48), M.ped, root, [0, 12, 0], [0, 0, 0], [1, 1, 1], false);
  const pg = petalGeo(22, 9.2, 0.36);
  for (const t of [{ n: 22, R: 34, y: 12.5, tilt: 0.95, s: [1.18, 1, 1.32], off: 0 }, { n: 20, R: 28, y: 15, tilt: 0.68, s: [1.05, 1.05, 1.18], off: 0.5 }, { n: 18, R: 22, y: 18.2, tilt: 0.42, s: [0.92, 1.08, 1.05], off: 0.25 }, { n: 16, R: 16.5, y: 21.5, tilt: 0.22, s: [0.78, 1.05, 0.9], off: 0.75 }])
    for (let i = 0; i < t.n; i++) { const a = (i + t.off) / t.n * TAU; mk(pg, M.lotus, root, [Math.sin(a) * t.R, t.y, Math.cos(a) * t.R], [-t.tilt, a, 0], t.s, false, 'YXZ'); }
  mk(new THREE.CylinderGeometry(15.5, 13.5, 5.5, 48), M.lotus, root, [0, 25.8, 0], [0, 0, 0], [1, 1, 1], false);
  mk(new THREE.TorusGeometry(15.5, 0.75, 10, 48), M.gold, root, [0, 28.4, 0], [Math.PI / 2, 0, 0], [1, 1, 1], false);

  // ---- 骨骼层级
  const body = new THREE.Group(); root.add(body);                       // 悬浮 / 转身
  const waist = new THREE.Group(); waist.position.set(0, 92, 0); body.add(waist);
  const up = new THREE.Group(); up.position.set(0, -92, 0); waist.add(up);   // 上身（以腰为轴）

  // ---- 曳地神袍（下身）
  mk(foldify(lathe([[24, 28], [21.5, 34], [18, 48], [14.6, 62], [11.8, 76], [10, 86], [7.4, 95]], 128), 95, 67, 1.9, 0.82, 13, -3), M.silk, body);
  mk(foldify(lathe([[27, 29], [23, 40], [18.6, 55], [15, 70], [12, 83], [8.4, 94.5]], 110, 0.42, TAU - 0.84), 95, 66, 2.2, 0.85, 9, -4), M.sway, body);
  addSway(body.children[body.children.length - 1].geometry, (x, y) => clamp((70 - y) / 60, 0, 1) * 0.35);
  // 外披长袍（开襟，自肩垂地，衣袂宽大）
  { const g = foldify(lathe([[8.6, 123], [13.5, 118], [16, 104], [19, 86], [24, 62], [29, 42], [33, 28]], 120, 0.55, TAU - 1.1), 118, 90, 2.4, 0.78, 10, 0);
    addSway(g, (x, y) => clamp((95 - y) / 70, 0, 1) * 0.5); mk(g, M.sway, up, [0, 0, -1.2]); }
  mk(ribbonGeo([[0, 95, 6], [0, 80, 8.4], [-0.8, 62, 11], [-1.8, 44, 13.8], [-2.6, 29, 16.4]], 7.2, 60, t => t * t * 0.3, t => 0.72 + 0.38 * Math.sin(t * 2.4)), M.goldSway, body, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);

  // ---- 躯干
  mk(torsoGeo(), M.silk, up);
  mk(new THREE.TorusGeometry(7.35, 0.65, 10, 56), M.gold, up, [0, 95.5, 0], [Math.PI / 2 + 0.06, 0, 0], [1.02, 0.76, 1]);
  for (const s of [-1, 1]) mk(tubeCurve([[s * 0.4, 124, 4.6], [s * 3.8, 116, 7.8], [s * 5.2, 106, 7.0], [s * 2.0, 97, 6.2]], 0.35, 0.25, 30, 6), M.gold, up, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  mk(new THREE.SphereGeometry(1.05, 18, 12), M.jade, up, [0, 121.2, 4.9], [0, 0, 0], [0.9, 1.1, 0.5]);   // 领口碧玉
  mk(lathe([[4.0, 124.2], [3.35, 127.5], [3.2, 131.5]], 48), M.skin, up);
  mk(new THREE.CylinderGeometry(3.7, 4.3, 4.2, 48, 1, true, 0.4, TAU - 0.8), M.silk, up, [0, 126.4, 0], [0, Math.PI, 0]);

  // ---- 镂空雕花古神肩甲 + 枝状金饰
  for (const s of [-1, 1]) {
    mk(new THREE.SphereGeometry(6.2, 28, 16, 0, TAU, 0, Math.PI * 0.5), M.gold, up, [s * 10.2, 120.6, 0], [0, 0, s * -0.42], [1.2, 0.62, 1.1]);
    for (let k = 0; k < 3; k++) mk(new THREE.SphereGeometry(5.6 - k * 0.6, 24, 10, 0, TAU, 0, Math.PI * 0.42), M.silk, up, [s * (11.5 + k * 0.9), 118.5 - k * 2.6, 0], [0, 0, s * (-0.62 - k * 0.15)], [1.15, 0.55, 1.05]);
    const branches = [[[0, 0, 0], [2.5, 3, 0.4], [4.2, 7, 0.2], [5.2, 11.5, -0.4]], [[0, 0, 0], [3.4, 1.8, 0.8], [6.8, 4.2, 0.6], [9.6, 7.8, 0]], [[0, 0, 0], [3.8, 0.4, 1.2], [7.6, 1.2, 1.0], [11.2, 3.6, 0.4]], [[0, 0, 0], [1.2, 3.4, -1.0], [1.6, 7.8, -1.8], [1.0, 12.4, -2.6]]];
    for (const br of branches) {
      const pts = br.map(([x, y, z]) => [s * (13 + x), 123 + y, 1 + z]);
      mk(tubeCurve(pts, 0.42, 0.06, 24, 6), M.gold, up, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
      const tip = pts[2];
      mk(tubeCurve([tip, [tip[0] + s * 2.2, tip[1] + 2.6, tip[2]], [tip[0] + s * 2.8, tip[1] + 4.6, tip[2] - 0.4]], 0.22, 0.04, 12, 5), M.gold, up, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
    }
  }

  // ---- 头部
  const neck = new THREE.Group(); neck.position.set(0, 128, 0); up.add(neck);
  const head = new THREE.Group(); head.position.set(0, 5.8, 0.5); neck.add(head);
  mk(headGeo(), M.head, head);
  for (const s of [-1, 1]) mk(new THREE.SphereGeometry(1.2, 16, 12), M.skin, head, [s * 4.95, -0.3, -0.2], [0, s * -0.25, s * 0.15], [0.36, 1.12, 0.58]);
  mk(new THREE.SphereGeometry(0.28, 12, 10), M.jade, head, [0, 1.95, 5.86], [0, 0, 0], [0.8, 1.3, 0.5], false);  // 眉心碧钿
  // 银白长发：头顶发片 + 中分发际
  { const cap = new THREE.SphereGeometry(5.95, 64, 40, 0, TAU, 0, Math.PI * 0.66); const cp = cap.attributes.position, cv = new V3();
    for (let i = 0; i < cp.count; i++) { cv.fromBufferAttribute(cp, i); const w = 0.22 * Math.sin(Math.atan2(cv.x, cv.z) * 30 + cv.y * 0.7); cp.setXYZ(i, cv.x * (0.99 + w * 0.025), cv.y * 1.12, cv.z * (1.05 + w * 0.025)); }
    cap.computeVertexNormals(); mk(cap, M.hair, head, [0, 1.05, -0.45], [-0.22, 0, 0]); }
  for (const s of [-1, 1]) {
    mk(tubeCurve([[0, 4.9, 5.0], [s * 2.6, 4.4, 4.5], [s * 4.9, 2.0, 2.8], [s * 5.4, -1.6, 0.5]], 1.7, 1.05, 24, 12), M.hair, head, [0, 0, 0], [0, 0, 0], [1, 0.92, 0.9]);
    // 垂于胸前的长发
    mk(ribbonGeo([[s * 4.6, 1.5, 2.2], [s * 6.0, -6, 3.2], [s * 7.0, -16, 4.6], [s * 7.6, -28, 5.4], [s * 7.2, -40, 4.8]], 4.2, 60, t => t * t * 0.5, t => 1 - t * 0.55, new V3(0, 0, 1)), M.hsway, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
    // 向两侧飘散的长发
    for (let k = 0; k < 3; k++) mk(ribbonGeo([[s * 5.4, -1 - k, -1.5 - k], [s * (11 + k * 3), -10 - k * 3, -4 - k], [s * (19 + k * 4), -22 - k * 4, -6], [s * (25 + k * 5), -36 - k * 4, -5]], 5.5 - k, 60, t => 0.15 + t * 0.9, t => 1 - t * 0.7, new V3(0, 0, 1)), M.hsway, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  }
  // 背后如瀑长发（多层）
  for (let k = 0; k < 4; k++) {
    const off = (k - 1.5) * 4.2;
    mk(ribbonGeo([[off * 0.6, 5.0, -5.4], [off, -6, -7.6], [off * 1.2, -22, -10.4], [off * 1.35, -42, -12.6], [off * 1.5, -62, -14.4]], 9.5, 70, t => t * t * 0.55, t => 0.85 + 0.25 * Math.sin(t * 2.2) - 0.4 * t, new V3(0, 0, -1)), M.hsway, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  }
  // 发髻 + 金色镂空神冠
  mk(new THREE.SphereGeometry(2.4, 24, 18), M.hair, head, [0, 7.6, -1.6], [-0.28, 0, 0], [1, 1.1, 0.95]);
  mk(new THREE.TorusGeometry(4.6, 0.35, 10, 48, Math.PI * 1.3), M.gold, head, [0, 5.4, -0.6], [1.35, 0, -Math.PI * 0.15], [1, 1, 1], false);
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.32, h = 3.4 - Math.abs(i) * 0.55;
    mk(tubeCurve([[Math.sin(a) * 4.4, 5.6, Math.cos(a) * 4.4 - 0.4], [Math.sin(a) * 4.7, 5.6 + h * 0.6, Math.cos(a) * 4.7 - 0.6], [Math.sin(a) * 4.3, 5.6 + h, Math.cos(a) * 4.3 - 0.9]], 0.26, 0.06, 12, 6), M.gold, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  }
  mk(new THREE.SphereGeometry(0.55, 14, 10), M.jade, head, [0, 8.6, 3.6], [0, 0, 0], [1, 1.3, 0.7], false);

  // ---- 双臂
  function hand(parent, side, palmUp) {
    const palm = new THREE.Group(); parent.add(palm);
    mk(new THREE.SphereGeometry(1.5, 20, 14), M.skin, palm, [0, -1.2, 0.1], [0, 0, 0], [0.88, 1.22, 0.52]);
    const specs = palmUp
      ? [[-1.05 * side, -0.8, 0.35, [[0, 0, 0], [-0.5 * side, -1.1, 0.6], [-0.6 * side, -2.0, 0.9]]], [-0.75 * side, -2.3, 0.15, [[0, 0, 0], [-0.1 * side, -1.6, 0.35], [-0.05 * side, -3.1, 0.75]]], [-0.22 * side, -2.5, 0.15, [[0, 0, 0], [0, -1.75, 0.35], [0, -3.35, 0.7]]], [0.32 * side, -2.4, 0.12, [[0, 0, 0], [0.05 * side, -1.6, 0.4], [0.1 * side, -3.0, 0.8]]], [0.82 * side, -2.15, 0.08, [[0, 0, 0], [0.15 * side, -1.3, 0.45], [0.2 * side, -2.4, 0.85]]]]
      : [[-1.05 * side, -0.9, 0.35, [[0, 0, 0], [-0.3 * side, -1.1, 1.15], [0.35 * side, -1.6, 1.65]]], [-0.75 * side, -2.2, 0.15, [[0, 0, 0], [0, -1.1, 1.25], [0, -0.6, 2.25]]], [-0.22 * side, -2.35, 0.15, [[0, 0, 0], [0, -1.15, 1.3], [0, -0.6, 2.3]]], [0.32 * side, -2.3, 0.12, [[0, 0, 0], [0, -1.1, 1.25], [0, -0.55, 2.2]]], [0.82 * side, -2.1, 0.08, [[0, 0, 0], [0, -0.95, 1.1], [0, -0.45, 1.95]]]];
    for (const [fx, fy, fz, pts] of specs) mk(tubeCurve(pts.map(([x, y, z]) => [fx + x, fy + y, fz + z]), 0.34, 0.18, 12, 8), M.skin, palm, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
    return palm;
  }
  function arm(side, palmUp) {
    const shoulder = new THREE.Group(); shoulder.position.set(10.8 * side, 120.2, 0); shoulder.rotation.order = 'YXZ'; up.add(shoulder);
    mk(new THREE.CapsuleGeometry(2.7, 18.5, 8, 20), M.silk, shoulder, [0, -11.5, 0]);
    const elbow = new THREE.Group(); elbow.position.set(0, -21.5, 0); elbow.rotation.order = 'YXZ'; shoulder.add(elbow);
    mk(new THREE.CylinderGeometry(2.45, 1.85, 19.5, 20), M.skin, elbow, [0, -10.5, 0]);
    mk(new THREE.TorusGeometry(2.05, 0.34, 8, 28), M.gold, elbow, [0, -18.6, 0], [Math.PI / 2, 0, 0], [1, 1, 1], false);
    mk(sleeveGeo(), M.sway, elbow, [0, 1.5, 0], [0, 0, 0], [1.1, 1, 1], false);
    const wrist = new THREE.Group(); wrist.position.set(0, -20.2, 0); elbow.add(wrist);
    hand(wrist, side, palmUp);
    return { shoulder, elbow, wrist };
  }
  const armR = arm(-1, false), armL = arm(1, true);

  // ---- 掌心本源光球
  const orb = new THREE.Group(); orb.position.set(0, -3.6, 5.2); armL.wrist.add(orb);
  mk(new THREE.SphereGeometry(2.6, 32, 24), M.jade, orb, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);

  // ---- 翠玉鎏金神剑 + 碧玉长穗（第一版持剑）
  const sword = new THREE.Group(); sword.position.set(0, -1.6, 1.15); sword.rotation.x = Math.PI / 2; armR.wrist.add(sword);
  mk(new THREE.CylinderGeometry(0.95, 1.02, 16, 16), M.jade, sword, [0, 0, 0]);
  for (const y of [-6, -2, 2, 6]) mk(new THREE.TorusGeometry(1.06, 0.22, 8, 24), M.gold, sword, [0, y, 0], [Math.PI / 2, 0, 0], [1, 1, 1], false);
  mk(new THREE.SphereGeometry(1.85, 20, 14), M.gold, sword, [0, -9.2, 0], [0, 0, 0], [1.1, 1.25, 0.85]);
  mk(new THREE.SphereGeometry(1.35, 18, 14), M.jade, sword, [0, -11.2, 0], [0, 0, 0], [0.95, 1.35, 0.75]);
  mk(ribbonGeo([[0, -12.5, 0], [1.8, -19, -2.5], [4.5, -27, -6.0], [8.2, -36, -8.5]], 3.2, 42, t => 0.15 + t * 0.95, t => 0.35 + Math.sin(t * 2.5) * 0.85), M.jsway, sword, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  mk(new THREE.BoxGeometry(7.2, 2.2, 2.8), M.gold, sword, [0, 8.8, 0]);
  for (const s of [-1, 1]) {
    mk(tubeCurve([[s * 2.5, 8.6, 0], [s * 6.8, 10.2, 0], [s * 10.6, 13.4, 0]], 1.15, 0.18, 18, 8), M.gold, sword, [0, 0, 0], [0, 0, 0], [1, 1, 0.62]);
    mk(tubeCurve([[s * 2.2, 8.2, 0], [s * 5.4, 7.2, 0], [s * 7.5, 5.2, 0]], 0.72, 0.14, 14, 8), M.gold, sword, [0, 0, 0], [0, 0, 0], [1, 1, 0.55]);
  }
  mk(new THREE.SphereGeometry(1.55, 18, 14), M.jade, sword, [0, 9.0, 1.35], [0, 0, 0], [0.9, 1.35, 0.55]);
  mk(new THREE.SphereGeometry(1.55, 18, 14), M.jade, sword, [0, 9.0, -1.35], [0, 0, 0], [0.9, 1.35, 0.55]);
  mk(lathe([[2.65, 10.2], [2.42, 38], [2.05, 68], [1.45, 84], [0.01, 95]], 4), M.jade, sword, [0, 0, 0], [0, Math.PI / 4, 0], [1, 1, 0.22]);
  mk(lathe([[0.75, 10.5], [0.55, 72], [0.01, 92]], 4), M.gold, sword, [0, 0, 0], [0, Math.PI / 4, 0], [1, 1, 0.28], false);
  const bladeBase = new THREE.Object3D(); bladeBase.position.set(0, 11, 0); sword.add(bladeBase);
  const bladeTip = new THREE.Object3D(); bladeTip.position.set(0, 95, 0); sword.add(bladeTip);

  // ---- 背后飘带
  mk(ribbonGeo([[-11, 120, -4], [-26, 136, -13], [-30, 158, -19], [0, 172, -22], [30, 158, -19], [26, 136, -13], [11, 120, -4]], 3.2, 160, t => Math.sin(t * Math.PI) * 0.45), M.sway, up, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);

  /* ---------------- 第一版持剑动作：举剑 → 挥斩 → 剑指 → 万剑归宗 ---------------- */
  const POSES = {
    rest:   { sx: -0.28, sy: -0.24, sz: -0.32, ex: -1.16, wx: 0.18 },
    raise:  { sx: -2.72, sy: 0.22,  sz: -0.28, ex: -0.28, wx: 1.08 },
    slash:  { sx: -0.72, sy: 0.98,  sz: 0.24,  ex: -0.22, wx: 1.48 },
    point:  { sx: -2.28, sy: -0.08, sz: -0.18, ex: -0.10, wx: 1.54 },
    gather: { sx: -2.96, sy: 0.0,   sz: -0.06, ex: 0.0,   wx: 1.56 },
  };
  const POSE_KEYS = [[0, 'rest'], [8.8, 'rest'], [10.0, 'raise'], [10.5, 'slash'], [10.9, 'slash'], [12.0, 'point'], [15.0, 'point'], [15.9, 'gather'], [18.4, 'gather'], [20.4, 'rest']];
  const cur = { ...POSES.rest };
  function poseAt(t) {
    if (t < 0) return POSES.rest;
    for (let i = 0; i < POSE_KEYS.length - 1; i++) {
      const [t0, a] = POSE_KEYS[i], [t1, b] = POSE_KEYS[i + 1];
      if (t >= t0 && t < t1) { let u = (t - t0) / (t1 - t0); u = (a === 'raise' && b === 'slash') ? u * u * (3 - 2 * u) : easeIO(u); for (const k in cur) cur[k] = lerp(POSES[a][k], POSES[b][k], u); return cur; }
    }
    return POSES.rest;
  }

  const orbWorld = new V3(), headWorld = new V3(), bladeBaseW = new V3(), bladeTipW = new V3();
  function update(seqT, time, awake) {
    const on = seqT >= 0;
    const p = poseAt(seqT);
    const breath = Math.sin(time * 0.9) * awake;
    const lift = on ? ss(4.5, 7.5, seqT) * (1 - ss(20.5, 24.5, seqT)) : 0;
    body.position.y = lift * 7 + breath * 1.2;
    body.rotation.y = 0;
    waist.rotation.x = 0.02 - 0.05 * lift + breath * 0.012;
    waist.rotation.z = Math.sin(time * 0.6) * 0.015 * awake;
    const look = on ? ss(10.9, 12.0, seqT) * (1 - ss(18.4, 20.2, seqT)) : 0;
    const hx = 0.16 - 0.2 * lift - 0.22 * look;
    neck.rotation.x = hx * 0.4; head.rotation.x = hx * 0.6;
    head.rotation.y = Math.sin(time * 0.35) * 0.05 * awake;
    U.uEye.value = on ? ss(5.0, 6.6, seqT) * (1 - ss(22.0, 23.6, seqT)) : 0;
    // 左手托珠（随苏醒微抬）
    armL.shoulder.rotation.set(-0.32 - 0.22 * lift + breath * 0.02, 0.15 + 0.05 * lift, 0.12 + 0.06 * lift);
    armL.elbow.rotation.set(-1.45 - 0.1 * lift, -0.75 + 0.2 * lift, 0); armL.wrist.rotation.x = 0.15 + 0.05 * lift;
    // 右手持剑
    armR.shoulder.rotation.set(p.sx, p.sy, p.sz);
    armR.elbow.rotation.set(p.ex, 0, 0); armR.wrist.rotation.x = p.wx;
    orb.position.y = -3.6 + Math.sin(time * 1.6) * 0.5 * awake;
    root.updateMatrixWorld(true);
    uInvRoot.value.copy(root.matrixWorld).invert();
    orb.getWorldPosition(orbWorld); head.getWorldPosition(headWorld);
    bladeBase.getWorldPosition(bladeBaseW); bladeTip.getWorldPosition(bladeTipW);
  }

  // 碎石采样点（静止石像姿态下）
  function sampleShards(n, rand) {
    update(-1, 0, 0);
    const out = [];
    const samplers = samples.map(m => {
      const s = new MeshSurfaceSampler(m).build();
      const p = m.geometry.attributes.position, ix = m.geometry.index; let area = 0; const a = new V3(), b = new V3(), c = new V3();
      const tri = ix ? ix.count / 3 : p.count / 3;
      for (let t = 0; t < tri; t++) { const i0 = ix ? ix.getX(t * 3) : t * 3, i1 = ix ? ix.getX(t * 3 + 1) : t * 3 + 1, i2 = ix ? ix.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(p, i0).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(p, i1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(p, i2).applyMatrix4(m.matrixWorld);
        area += b.sub(a).cross(c.sub(a)).length() * 0.5; }
      return { m, s, area };
    });
    const total = samplers.reduce((x, y) => x + y.area, 0);
    const pick = () => { let r = rand() * total; for (const it of samplers) { r -= it.area; if (r <= 0) return it; } return samplers[0]; };
    const P = new V3(), N = new V3(), inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), Pl = new V3();
    for (let i = 0; i < n; i++) {
      const it = pick();
      it.s.sample(P, N);
      P.applyMatrix4(it.m.matrixWorld); N.transformDirection(it.m.matrixWorld);
      Pl.copy(P).applyMatrix4(inv);
      const d = clamp(Pl.distanceTo(new V3(0, 112, 8)) / 138, 0, 1);
      const w = 0.5 + 0.5 * Math.sin(Pl.x * 0.14 + Pl.y * 0.08) * Math.sin(Pl.y * 0.12 - Pl.z * 0.16);
      const g = d * 0.82 + w * 0.18;
      out.push({ p: P.clone(), n: N.clone(), trig: (g + 0.12) / 1.24 });
    }
    return out;
  }

  return { root, meshes, update, sampleShards, orbWorld, headWorld, bladeBaseW, bladeTipW, uniforms: U };
}
