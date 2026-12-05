import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =========================================================
   基础参数与渲染器
   ========================================================= */
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const DEBUG_POSE = params.get('pose');
const DEBUG_T = params.has('t') ? parseFloat(params.get('t')) : null;
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const Q = isMobile ? 0.55 : 1;

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lin = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
const ss = (a, b, x) => { const t = lin(a, b, x); return t * t * (3 - 2 * t); };
const easeIO = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeIn = t => t * t * t;
const lerp = (a, b, t) => a + (b - a) * t;
let seed = 20260815;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

const renderer = new THREE.WebGLRenderer({ antialias: !isMobile, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, isMobile ? 1.6 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.96;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const FOG_BASE = new THREE.Color(0.028, 0.062, 0.086);   // 幽邃青黛夜雾
const FOG_DIVINE = new THREE.Color(0.055, 0.082, 0.092); // 觉醒时保持深邃夜幕衬托神女金虹光晕
scene.fog = new THREE.FogExp2(FOG_BASE.clone(), 0.00052);

const portrait = innerWidth / innerHeight < 0.8;
const camera = new THREE.PerspectiveCamera(portrait ? 64 : 50, innerWidth / innerHeight, 1, 20000);
camera.position.set(28, 12, portrait ? 245 : 172);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 102, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.enablePan = false;
controls.rotateSpeed = 0.55;
controls.zoomSpeed = 0.82;
controls.minDistance = 42;
controls.maxDistance = 900;
controls.maxPolarAngle = 2.08;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.32;
controls.enabled = !CAPTURE;

/* 全局共享 Uniforms */
const U = {
  uTime: { value: 0 }, uCrack: { value: 0 }, uReveal: { value: 0 }, uDivine: { value: 0 }, uFlash: { value: 0 }, uHover: { value: 0 },
  uSunDir: { value: new V3(0.68, 0.50, 0.53).normalize() },
  uSunCol: { value: new V3(1.0, 0.88, 0.72) },
  uSkyCol: { value: new V3(0.12, 0.26, 0.34) },
  uGroundCol: { value: new V3(0.12, 0.10, 0.08) },
  uRimCol: { value: new V3(0.38, 0.86, 0.76) },
  uFogCol: { value: new V3(FOG_BASE.r, FOG_BASE.g, FOG_BASE.b) },
  uFogDensity: { value: 0.00052 },
};

/* =========================================================
   GLSL 噪声与雾效
   ========================================================= */
const NOISE = /* glsl */`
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
float fbm(vec3 p){float f=0.0,a=0.5;for(int i=0;i<4;i++){f+=a*snoise(p);p*=2.03;a*=0.5;}return f;}
vec3 hash3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return fract(sin(p)*43758.5453123);}
float voronoiEdge(vec3 x){
  vec3 p=floor(x); vec3 f=fract(x); float d1=8.0,d2=8.0;
  for(int k=-1;k<=1;k++)for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec3 b=vec3(float(i),float(j),float(k)); vec3 r=b+hash3(p+b)-f; float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;}
  }
  return sqrt(d2)-sqrt(d1);
}
`;
const FOGF = /* glsl */`
uniform vec3 uFogCol; uniform float uFogDensity;
vec3 applyFog(vec3 col, vec3 wp){ float d=length(wp-cameraPosition); float f=1.0-exp(-uFogDensity*uFogDensity*d*d); return mix(col,uFogCol,clamp(f,0.0,1.0)); }
`;

/* =========================================================
   神女多材质着色器（青苍古石 <-> 玉肌 / 流仙绸 / 鎏金 / 银丝 / 翠玉 / 金莲）
   ========================================================= */
const STATUE_VS = /* glsl */`
attribute float aSway;
uniform float uTime, uSway, uDivine;
varying vec3 vWP; varying vec3 vN; varying vec3 vLP; varying vec2 vUv;
void main(){
  vLP = position;
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  if(uSway > 0.5){
    float s = aSway * (0.25 + 0.75 * uDivine);
    wp.x += sin(uTime * 0.95 + s * 4.5 + wp.y * 0.025) * s * 6.5;
    wp.z += cos(uTime * 0.75 + s * 3.8 + wp.x * 0.02) * s * 5.2;
    wp.y += sin(uTime * 1.15 + s * 5.2) * s * 1.8;
  }
  vWP = wp.xyz;
  vN = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const STATUE_FS = /* glsl */`
uniform float uTime, uCrack, uReveal, uDivine, uFlash, uHover, uPart, uHead, uStoneOnly;
uniform vec3 uSunDir, uSunCol, uSkyCol, uGroundCol, uRimCol;
varying vec3 vWP; varying vec3 vN; varying vec3 vLP; varying vec2 vUv;
${NOISE}
${FOGF}

float revealField(vec3 p){
  // 从眉心/心口神核向外扩散，莲座略晚绽放
  float d = clamp(length(p - vec3(0.0, 122.0, 6.0)) / 138.0, 0.0, 1.0);
  float w = 0.5 + 0.5 * sin(p.x * 0.14 + p.y * 0.08) * sin(p.y * 0.12 - p.z * 0.16);
  return d * 0.82 + w * 0.18;
}

// 精细神女面容绘制（严格遵循三庭五眼东方古典神女比例，参考 step_52_shot_5）
vec3 shadeGoddessFace(vec3 baseSkin, vec3 lp, vec3 N, vec3 V, float div){
  if(lp.z < 1.2) return baseSkin;
  float ax = abs(lp.x);
  float y = lp.y;

  // 柔美双颊与眼尾珊瑚胭脂晕染
  float cheek = exp(-(pow((ax - 2.30) / 1.35, 2.0) + pow((y + 0.85) / 1.25, 2.0)));
  float eyeRouge = exp(-(pow((ax - 2.95) / 0.92, 2.0) + pow((y - 0.52) / 0.55, 2.0)));
  float lidShadow = exp(-(pow((ax - 2.05) / 1.15, 2.0) + pow((y - 0.75) / 0.38, 2.0)));
  baseSkin = mix(baseSkin, vec3(0.78, 0.40, 0.36), cheek * 0.20 + eyeRouge * 0.38 + lidShadow * 0.24);

  // 鼻翼微影与鼻梁柔光，增强立体感
  float nostril = exp(-(pow((ax - 0.52) / 0.22, 2.0) + pow((y + 1.48) / 0.16, 2.0)));
  baseSkin *= 1.0 - nostril * 0.25;

  // 樱桃朱唇（饱满M字唇珠、微扬嘴角与水润高光）
  float lipWave = -2.22 - 0.10 * cos(clamp(lp.x * 2.5, -3.14, 3.14));
  float uLip = exp(-(pow(lp.x / 1.22, 2.0) + pow((y - lipWave) / 0.22, 2.0)));
  float lLip = exp(-(pow(lp.x / 1.06, 2.0) + pow((y + 2.62) / 0.28, 2.0)));
  float lipAmt = clamp(uLip * 0.92 + lLip, 0.0, 1.0) * smoothstep(1.42, 0.80, ax);
  vec3 lipCol = mix(vec3(0.76, 0.28, 0.25), vec3(0.64, 0.19, 0.18), uLip);
  float lipSpec = pow(max(dot(N, normalize(vec3(0.22, 0.38, 1.0))), 0.0), 52.0) * lLip * 0.30;
  baseSkin = mix(baseSkin, lipCol + lipSpec, lipAmt * 0.92);
  float seam = exp(-pow((y + 2.41 + 0.05 * cos(lp.x * 2.2)) / 0.048, 2.0)) * smoothstep(1.25, 0.35, ax);
  baseSkin *= 1.0 - seam * 0.42;

  // 修长斜飞剑眉/远山黛眉（前浓后淡、眉峰微扬）
  float bx = ax - 0.78;
  float browCurve = 1.36 + 0.28 * sin(clamp(bx / 2.65, 0.0, 1.0) * 2.15) + 0.04 * bx;
  float browW = 0.16 * (1.0 - 0.62 * clamp(bx / 2.85, 0.0, 1.0));
  float brow = smoothstep(browW + 0.055, browW * 0.2, abs(y - browCurve)) * smoothstep(-0.08, 0.32, bx) * smoothstep(2.95, 2.15, bx);
  baseSkin = mix(baseSkin, vec3(0.18, 0.15, 0.15), brow * 0.86);

  // 灵动丹凤神眸（微挑温婉眼型、硕大深邃翠珀瞳仁上下贴合眼睑，绝无三白眼）
  float ex = ax - 1.92;
  float tilt = 0.065 * ex;
  float ey = y - (0.32 + tilt);
  float ux = clamp(ex / 1.08, -1.0, 1.0);
  float yTop = 0.43 * cos(ux * 1.48);
  float yBot = -0.33 * cos(ux * 1.48);
  float inX = step(abs(ex), 1.07);
  float open = smoothstep(0.032, -0.018, ey - yTop) * smoothstep(-0.032, 0.018, ey - yBot) * inX;
  if(open > 0.001){
    float lidAO = smoothstep(yTop + 0.04, yTop - 0.34, ey);
    vec3 sclera = vec3(0.75, 0.76, 0.79) * (0.52 + 0.48 * lidAO);
    // 瞳仁微向上睑轻敛（温柔悲悯的神女眼神，绝不呆板瞪视）
    vec2 ic = vec2(ex + 0.03, ey - 0.11);
    float ir = length(ic);
    float irisMask = smoothstep(0.50, 0.44, ir);
    float ang = atan(ic.y, ic.x);
    float fibers = 0.5 + 0.5 * sin(ang * 32.0 + snoise(vec3(ic * 16.0, 1.0)) * 2.0);
    vec3 iris = mix(vec3(0.06, 0.17, 0.17), vec3(0.40, 0.52, 0.38), fibers * 0.65 + smoothstep(0.45, 0.12, ir) * 0.55);
    iris *= (0.42 + 0.70 * smoothstep(0.49, 0.22, ir)) * (0.65 + 0.35 * lidAO);
    float pupil = smoothstep(0.21, 0.15, ir);
    iris = mix(iris, vec3(0.015, 0.018, 0.022), pupil);
    float hl1 = smoothstep(0.095, 0.025, length(ic - vec2(-0.14, 0.12)));
    float hl2 = smoothstep(0.055, 0.014, length(ic - vec2(0.13, -0.12)));
    iris += vec3(1.0, 0.98, 0.94) * (hl1 + hl2 * 0.65);
    iris += vec3(0.28, 0.82, 0.62) * smoothstep(0.42, 0.16, ir) * (1.0 - pupil) * div * 0.26;
    vec3 eyeCol = mix(sclera, iris, irisMask);
    baseSkin = mix(baseSkin, eyeCol, open);
  }
  // 浓密上眼线、柔美凤尾眼线、卧蚕下睫与双眼皮折痕
  float lash = exp(-pow((ey - yTop) / 0.075, 2.0)) * smoothstep(-1.08, -0.80, ex) * smoothstep(1.32, 0.88, ex);
  float wing = exp(-pow((ey - 0.04 * (ex - 0.95)) / 0.052, 2.0)) * smoothstep(0.84, 1.02, ex) * smoothstep(1.42, 1.04, ex);
  float lowLash = exp(-pow((ey - yBot) / 0.045, 2.0)) * smoothstep(-0.85, -0.15, ex) * smoothstep(1.10, 0.55, ex);
  float crease = exp(-pow((ey - yTop - 0.19) / 0.038, 2.0)) * smoothstep(1.02, 0.18, abs(ex));
  baseSkin = mix(baseSkin, vec3(0.04, 0.03, 0.04), clamp(lash * 0.96 + wing * 0.86 + lowLash * 0.38, 0.0, 1.0));
  baseSkin *= 1.0 - crease * 0.25;
  return baseSkin;
}

void main(){
  vec3 N = normalize(vN); if(!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWP);
  vec3 L = normalize(uSunDir);
  float ndl = max(dot(N, L), 0.0);
  float wrap = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0);
  float hemi = N.y * 0.5 + 0.5;
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);

  // 1) 青苍古石材质（参考牧神记神女石像：青灰苍石 + 幽碧铜绿苔痕 + 岁月风化）
  float n1 = fbm(vWP * 0.048);
  float n2 = snoise(vWP * 0.38);
  vec3 stone = vec3(0.21, 0.25, 0.26) * (0.78 + 0.38 * n1) + 0.025 * n2;
  float patina = smoothstep(0.32, 0.88, N.y * 0.65 + n1 * 0.75);
  stone = mix(stone, vec3(0.13, 0.26, 0.23), patina * 0.52);
  float streak = smoothstep(0.28, 0.88, snoise(vec3(vWP.x * 0.09, vWP.y * 0.01, vWP.z * 0.09)));
  stone *= 1.0 - streak * 0.24;
  float ao = clamp(0.55 + 0.45 * hemi + n1 * 0.14, 0.0, 1.0);
  vec3 stoneLit = uSunCol * ndl * 0.95 + mix(uGroundCol, uSkyCol, hemi) * 0.92;
  vec3 col = stone * stoneLit * ao;
  col += uRimCol * fres * 0.38;
  col += vec3(0.55, 0.95, 0.82) * fres * uHover * 0.85;

  // 2) 石壳裂纹与真身显露遮罩
  float g = revealField(vWP) + snoise(vWP * 0.085) * 0.045;
  float thr = uReveal * 1.24 - 0.12;
  float m = 0.0, edge = 0.0, crack = 0.0;
  if(uStoneOnly < 0.5){
    m = smoothstep(thr + 0.008, thr - 0.008, g);
    edge = smoothstep(thr + 0.055, thr, g) * (1.0 - m) * step(0.0001, uReveal) * step(uReveal, 0.9999);
    if(uCrack > 0.001 && m < 0.999){
      float e = voronoiEdge(vWP * 0.08 + vec3(snoise(vWP * 0.04)) * 0.45);
      float e2 = voronoiEdge(vWP * 0.24 + 2.7);
      float spread = smoothstep(uCrack * 1.18, uCrack * 1.18 - 0.14, g);
      float line = (1.0 - smoothstep(0.0, 0.048, e)) + (1.0 - smoothstep(0.0, 0.032, e2)) * 0.5 * smoothstep(0.35, 1.0, uCrack);
      crack = clamp(line, 0.0, 1.0) * spread;
    }
  }
  col = mix(col, col * 0.28, crack);
  // 裂纹金翠交辉
  vec3 gold = vec3(1.0, 0.76, 0.36);
  vec3 jade = vec3(0.28, 0.95, 0.72);
  vec3 seamGlow = mix(gold, jade, 0.35 + 0.35 * sin(g * 16.0 - uTime * 3.0));
  float pulse = 0.78 + 0.22 * sin(uTime * 5.5 + g * 18.0);
  vec3 emiss = seamGlow * crack * 1.95 * pulse * (1.0 - m) + gold * edge * 3.2 + vec3(1.0, 0.95, 0.82) * edge * edge * 2.2;

  // 3) 精细神女真身多材质着色（参考视频：温润玉肌 / 月白青缃仙绸 / 鎏金华饰 / 银霜青丝 / 帝王翠玉 / 盛放金莲）
  if(m > 0.001){
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 36.0);
    vec3 dcol = vec3(0.0);

    if(uPart < 1.5){
      // 1: 温润羊脂玉肌（45°立体明暗雕塑感）
      vec3 skin = vec3(0.84, 0.69, 0.62);
      if(uHead > 0.5) skin = shadeGoddessFace(skin, vLP, N, V, uDivine);
      vec3 sss = vec3(0.82, 0.36, 0.30) * pow(wrap, 2.0) * (1.0 - ndl) * 0.22;
      vec3 light = uSunCol * (0.16 + 0.68 * ndl + 0.16 * wrap) + mix(vec3(0.08, 0.10, 0.13), vec3(0.20, 0.26, 0.32), hemi) * 0.45;
      dcol = skin * light + sss + vec3(0.95, 0.88, 0.82) * pow(max(dot(N, H), 0.0), 32.0) * 0.09;
      dcol += vec3(0.55, 0.90, 0.80) * fres * (0.14 + 0.16 * uDivine);
    } else if(uPart < 2.5){
      // 2: 月白青缃流仙丝绸（柔滑缎面光泽 + 细腻暗纹，无杂乱亮圈）
      float brocade = sin(vWP.x * 1.2 + sin(vWP.y * 0.8) * 1.5) * sin(vWP.y * 1.1 + vWP.z * 1.2) * 0.5 + 0.5;
      float grad = clamp((vWP.y - 28.0) / 95.0, 0.0, 1.0);
      vec3 silk = mix(vec3(0.38, 0.48, 0.52), vec3(0.74, 0.77, 0.80), grad);
      silk = mix(silk, vec3(0.70, 0.64, 0.52), brocade * 0.18);
      vec3 light = uSunCol * (0.20 + 0.62 * wrap) + mix(uGroundCol, uSkyCol, hemi) * 0.52;
      float sheen = pow(1.0 - abs(dot(N, V)), 2.8);
      dcol = silk * light + vec3(0.88, 0.80, 0.62) * sheen * (0.18 + 0.16 * uDivine);
      dcol += mix(jade, gold, 0.6) * fres * (0.12 + 0.18 * uDivine);
    } else if(uPart < 3.5){
      // 3: 对称缠枝莲纹鎏金束胸 / 金簪花钿（告别噪点斑块，呈现精致雕花金丝质感）
      float scroll = sin(abs(vLP.x) * 2.4 + sin(vLP.y * 1.4) * 1.8) * cos(vLP.y * 1.8 - cos(abs(vLP.x) * 1.9) * 1.4);
      float relief = smoothstep(-0.2, 0.65, scroll);
      vec3 baseG = mix(vec3(0.52, 0.39, 0.19), vec3(0.84, 0.70, 0.42), relief * 0.75 + 0.25);
      float spG = pow(max(dot(N, H), 0.0), 48.0);
      dcol = baseG * (uSunCol * (0.26 + 0.66 * wrap) + vec3(0.14, 0.11, 0.07)) + vec3(1.05, 0.92, 0.65) * spG * (0.45 + 0.35 * relief);
      dcol += gold * fres * (0.20 + 0.28 * uDivine);
    } else if(uPart < 4.5){
      // 4: 银霜青丝（月白银灰仙发 + 丝缕各向异性高光）
      float strand = sin(vWP.x * 3.8 + vWP.z * 3.4 + snoise(vWP * 0.45) * 3.0) * 0.5 + 0.5;
      vec3 hair = mix(vec3(0.22, 0.27, 0.30), vec3(0.58, 0.63, 0.66), 0.4 + 0.5 * strand);
      float aniso = pow(1.0 - abs(N.y * 0.65 - 0.25), 10.0);
      dcol = hair * (uSunCol * (0.28 + 0.55 * wrap) + mix(uGroundCol, uSkyCol, hemi) * 0.55) + vec3(0.85, 0.88, 0.92) * aniso * 0.22;
      dcol += vec3(0.68, 0.80, 0.80) * fres * 0.22;
    } else if(uPart < 5.5){
      // 5: 帝王翠玉神剑 / 灵珠 / 碧玉流苏（浓郁帝王绿通透玉质，剑锋清亮不刺白）
      float vein = snoise(vWP * 0.22 - vec3(0.0, uTime * 1.4, 0.0)) * 0.5 + 0.5;
      float flow = sin(dot(vWP, vec3(0.08, 0.11, 0.08)) - uTime * 6.5) * 0.5 + 0.5;
      vec3 jd = mix(vec3(0.02, 0.28, 0.16), vec3(0.10, 0.68, 0.42), 0.35 + 0.65 * vein);
      dcol = jd * (0.45 + 0.65 * wrap) + vec3(0.18, 0.82, 0.52) * (0.18 + 0.28 * flow * uDivine);
      dcol += vec3(0.75, 1.0, 0.88) * pow(max(dot(N, H), 0.0), 52.0) * 0.65 + gold * fres * 0.32;
    } else {
      // 6: 盛放圣金莲台（层次分明的半透明琥珀流金莲瓣，瓣瓣清晰）
      float rib = pow(abs(sin(atan(vWP.x, vWP.z) * 18.0)), 6.0);
      float hGrad = clamp((vWP.y - 10.0) / 20.0, 0.0, 1.0);
      vec3 petal = mix(vec3(0.45, 0.26, 0.08), vec3(0.86, 0.66, 0.28), hGrad * 0.72 + rib * 0.28);
      dcol = petal * (0.35 + 0.58 * wrap) + gold * (rib * 0.22 + fres * 0.48) * (0.35 + 0.55 * uDivine);
      dcol += vec3(0.95, 0.82, 0.46) * smoothstep(0.65, 1.0, hGrad) * 0.22 * uDivine;
    }

    dcol *= 1.0 + uFlash * 0.65;
    col = mix(col, dcol, m);
  }
  col += emiss;
  col = applyFog(col, vWP);
  gl_FragColor = vec4(col, 1.0);
}`;

function goddessMat(part, { sway = false, head = false, stoneOnly = false } = {}) {
  const u = { ...U, uPart: { value: part }, uSway: { value: sway ? 1 : 0 }, uHead: { value: head ? 1 : 0 }, uStoneOnly: { value: stoneOnly ? 1 : 0 } };
  if (stoneOnly) { u.uCrack = { value: 0 }; u.uReveal = { value: 0 }; }
  return new THREE.ShaderMaterial({ uniforms: u, vertexShader: STATUE_VS, fragmentShader: STATUE_FS, side: THREE.DoubleSide });
}
const MAT_SKIN  = goddessMat(1);
const MAT_HEAD  = goddessMat(1, { head: true });
const MAT_SILK  = goddessMat(2);
const MAT_SWAY  = goddessMat(2, { sway: true });
const MAT_GOLD  = goddessMat(3);
const MAT_HAIR  = goddessMat(4);
const MAT_HSWAY = goddessMat(4, { sway: true });
const MAT_JADE  = goddessMat(5);
const MAT_JSWAY = goddessMat(5, { sway: true });
const MAT_LOTUS = goddessMat(6);
const MAT_PED   = goddessMat(1, { stoneOnly: true });

/* =========================================================
   参数化精雕几何工具
   ========================================================= */
function lathe(pts, segs = 72, phiStart = 0, phiLen = TAU) {
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs, phiStart, phiLen);
}
function foldify(g, topY, span, amp, zs = 0.84, freq = 11, sweep = 0) {
  const pos = g.attributes.position, v = new V3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ang = Math.atan2(v.x, v.z);
    const k = clamp((topY - v.y) / span, 0, 1);
    const fold = (Math.sin(ang * freq + k * 1.6) + Math.sin(ang * 6 + 1.1) * 0.55 + Math.sin(ang * 19 + 0.3) * 0.22) * k * k * amp;
    const r = Math.hypot(v.x, v.z) || 1e-4, nr = r + fold;
    pos.setXYZ(i, v.x * nr / r + sweep * k * k, v.y, v.z * nr / r * zs - Math.abs(sweep) * 0.35 * k * k);
  }
  g.computeVertexNormals();
  return g;
}
function ribbonGeo(points, width, segs = 140, swayFn = t => t, taper = t => 1) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new V3(...p)), false, 'centripetal');
  const pos = [], sway = [], idx = [], uv = [];
  const rad = new V3(), side = new V3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), T = curve.getTangentAt(t);
    rad.set(p.x, 0, p.z); if (rad.lengthSq() < 1e-3) rad.set(0, 0, 1); rad.normalize();
    side.crossVectors(T, rad); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize();
    const w = width * taper(t) * 0.5;
    pos.push(p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
    const s = swayFn(t); sway.push(s, s); uv.push(0, t, 1, t);
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function tubeCurve(points, r0, r1, segs = 36, radSegs = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new V3(...p)));
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), r = lerp(r0, r1, t);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radSegs; j++) {
      const a = j / radSegs * TAU, c = Math.cos(a), s = Math.sin(a);
      pos.push(p.x + (N.x * c + B.x * s) * r, p.y + (N.y * c + B.y * s) * r, p.z + (N.z * c + B.z * s) * r);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radSegs; j++) {
    const a = i * (radSegs + 1) + j, b = a + 1, c = a + radSegs + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function rockify(g, amt = 0.25, fx = 1.3, squash = null) {
  const pos = g.attributes.position, v = new V3(), n = new V3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); n.copy(v).normalize();
    const f = 1 + amt * (Math.sin(n.x * fx * 3.1 + 1.2) * Math.sin(n.y * fx * 2.7 + 0.5) * Math.sin(n.z * fx * 3.3 + 2.1) + 0.5 * Math.sin(n.x * 9.1 + n.z * 7.3));
    v.multiplyScalar(f);
    if (squash) squash(v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/* 立体盛放莲花瓣（带中脉折脊与上翘尖瓣） */
function lotusPetalGeo(len = 18, wid = 7.2, curl = 0.32) {
  const nu = 14, nv = 20, pos = [], idx = [];
  for (let side = 0; side < 2; side++) {
    const base = pos.length / 3, th = side ? -0.45 : 0.45;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1, v = j / nv;
      const wProfile = Math.sin(Math.pow(v, 0.72) * Math.PI) * (1 - 0.18 * v * v);
      const x = u * wid * 0.5 * wProfile;
      const cup = (1 - u * u) * 1.45 * Math.sin(v * Math.PI) - Math.abs(u) * 0.35;
      const y = v * len * 0.38 + Math.pow(v, 2.2) * len * curl;
      const z = v * len * 0.92 - cup + th * (1 - v * 0.7);
      pos.push(x, y, z);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (side === 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* 精细神女面容解剖雕塑网格 */
const cosApprox = Math.cos;
function sculptGoddessHead() {
  const nu = 104, nv = 84, pos = [], uv = [], idx = [];
  const rx = 5.35, ry = 6.35, rz = 5.95;
  for (let j = 0; j <= nv; j++) {
    const v = j / nv, th = v * Math.PI;
    const sy = Math.cos(th), sr = Math.sin(th);
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, ph = (u - 0.5) * TAU;
      let x = Math.sin(ph) * sr * rx;
      let y = sy * ry;
      let z = Math.cos(ph) * sr * rz;

      // 精致东方鹅蛋脸（自颧骨向下圆润自然收窄，柔美不尖刻）
      const jawTaper = ss(0.10, -0.90, sy);
      x *= 1.0 - 0.29 * jawTaper;
      if (z > 0) z *= 1.0 - 0.11 * ss(-0.32, -0.92, sy);

      if (Math.cos(ph) > 0.05) {
        const front = ss(0.05, 0.45, Math.cos(ph));
        const ax = Math.abs(x);
        let dz = 0;

        // 额头与苹果肌柔润起伏
        dz += 0.28 * Math.exp(-(Math.pow(x / 3.4, 2) + Math.pow((y - 2.4) / 2.0, 2)));
        dz += 0.30 * Math.exp(-(Math.pow((ax - 2.15) / 1.45, 2) + Math.pow((y + 0.45) / 1.45, 2)));
        // 圆润柔美下巴（无尖锐折痕）
        dz += 0.30 * Math.exp(-(Math.pow(x / 1.65, 2) + Math.pow((y + 4.15) / 1.25, 2)));
        dz -= 0.07 * Math.exp(-(Math.pow(x / 1.35, 2) + Math.pow((y + 3.1) / 0.42, 2)));

        // 眉弓与丹凤眼睑
        const browY = 1.36 + 0.24 * Math.sin(clamp((ax - 0.78) / 2.6, 0, 1) * 2.15);
        dz += 0.15 * Math.exp(-(Math.pow((ax - 1.95) / 1.45, 2) + Math.pow((y - browY) / 0.36, 2)));
        const ey = 0.32 + 0.065 * (ax - 1.92);
        dz -= 0.15 * Math.exp(-(Math.pow((ax - 1.92) / 1.12, 2) + Math.pow((y - ey) / 0.68, 2)));
        dz += 0.22 * Math.exp(-(Math.pow((ax - 1.90) / 0.92, 2) + Math.pow((y - ey) / 0.44, 2)));

        // 秀挺琼鼻（山根 y=0.5 -> 鼻尖 y=-1.32）
        const bridgeW = 0.48 + 0.22 * ss(0.8, -1.3, y);
        dz += 0.72 * Math.exp(-Math.pow(x / bridgeW, 2)) * Math.exp(-Math.pow((y + 0.42) / 1.35, 2));
        dz += 0.64 * Math.exp(-(Math.pow(x / 0.56, 2) + Math.pow((y + 1.32) / 0.48, 2)));
        dz += 0.20 * Math.exp(-(Math.pow((ax - 0.54) / 0.30, 2) + Math.pow((y + 1.46) / 0.28, 2)));

        // M字樱桃唇珠与饱满下唇（y = -2.22 .. -2.62）
        const lipWave = -2.22 - 0.09 * cosApprox(clamp(x * 2.5, -3.14, 3.14));
        dz += 0.30 * Math.exp(-(Math.pow(x / 1.15, 2) + Math.pow((y - lipWave) / 0.23, 2)));
        dz += 0.34 * Math.exp(-(Math.pow(x / 0.98, 2) + Math.pow((y + 2.62) / 0.27, 2)));
        dz -= 0.10 * Math.exp(-(Math.pow(x / 1.10, 2) + Math.pow((y + 2.41) / 0.07, 2)));

        z += dz * front;
      }
      pos.push(x, y, z);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* 窈窕神女躯干（纤腰 + 柔和胸线 + 优雅肩颈曲线） */
function sculptTorsoGeo(corsetOnly = false) {
  const nu = 72, nv = 52, pos = [], idx = [];
  const yMin = corsetOnly ? 92 : 88, yMax = corsetOnly ? 117.5 : 126.5;
  for (let j = 0; j <= nv; j++) {
    const v = j / nv, y = lerp(yMin, yMax, v);
    // 基础半径轮廓：臀88 -> 纤腰96.5 -> 胸112.5 -> 肩122 -> 领口126.5
    let rx = 7.2, rz = 5.4;
    if (y < 97) { const k = (97 - y) / 9; rx = 6.9 + 3.4 * k * k; rz = 5.1 + 2.6 * k * k; }
    else if (y < 120) { const k = (y - 97) / 23; rx = 6.9 + 4.6 * Math.sin(k * 1.35); rz = 5.1 + 2.3 * Math.sin(k * 1.45); }
    else { const k = (y - 120) / 6.5; rx = lerp(11.3, 4.1, easeIO(k)); rz = lerp(6.8, 3.8, easeIO(k)); }
    if (corsetOnly) { rx += 0.28; rz += 0.28; }

    for (let i = 0; i <= nu; i++) {
      const u = i / nu, a = u * TAU;
      const sx = Math.sin(a), cz = Math.cos(a);
      let x = sx * rx, z = cz * rz, yy = y;
      // 柔和自然女性胸线（杜绝生硬球体）
      if (cz > 0) {
        const bust = Math.exp(-(Math.pow((Math.abs(x) - 3.6) / 3.3, 2) + Math.pow((y - 112.0) / 5.4, 2)));
        z += bust * 3.1 * cz;
        yy += bust * 0.35;
      } else {
        // 蝴蝶骨与背部微凹腰窝
        z += 0.55 * Math.exp(-(Math.pow(x / 2.2, 2) + Math.pow((y - 102) / 9, 2)));
      }
      // 束胸V字雕花上缘裁剪效用
      if (corsetOnly) {
        yy += (cz > 0 ? 1.6 * Math.cos(a * 2) : -1.2) * ss(0.75, 1.0, v);
        yy -= (cz > 0 ? 2.8 * Math.pow(cz, 3) : 0) * ss(0.25, 0.0, v);
      }
      pos.push(x, yy, z);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* 广袖流仙袖（贴合前臂垂坠飘逸大袖） */
function immortalSleeveGeo() {
  const nu = 16, nv = 22, pos = [], sw = [], idx = [];
  for (const s of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const close = 1 - 0.92 * ss(0.84, 1.0, v);
      const x = s * (2.6 + 3.2 * Math.sin(v * Math.PI * 0.85) + 0.85 * Math.sin(u * 10 + v * 5)) * close;
      const y = 1 - u * 23 - v * v * 8 + Math.sin(v * 6 + u * 3) * 0.6;
      const z = -0.8 - v * 32 * Math.pow(u, 0.45) + Math.sin(u * Math.PI) * 2.2 * v;
      pos.push(x, y, z); sw.push(v * v * 0.65);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* =========================================================
   神国神女主体组装
   ========================================================= */
const statue = new THREE.Group(); scene.add(statue);
const statueMeshes = [], sampleMeshes = [];
function mk(geo, mat, parent, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], sample = true, order = 'XYZ') {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p); m.rotation.order = order; m.rotation.set(...r); m.scale.set(...s);
  parent.add(m); statueMeshes.push(m); if (sample) sampleMeshes.push(m);
  return m;
}

// --- 1. 古石残坛与四层盛放金莲宝座（参考牧神记神女莲台）
mk(new THREE.CylinderGeometry(58, 64, 5, 8), MAT_PED, statue, [0, 2.5, 0], [0, Math.PI / 8, 0], [1, 1, 1], false);
mk(new THREE.CylinderGeometry(48, 53, 5, 8), MAT_PED, statue, [0, 7.5, 0], [0, Math.PI / 8, 0], [1, 1, 1], false);
mk(new THREE.CylinderGeometry(36, 41, 4, 48), MAT_PED, statue, [0, 12, 0], [0, 0, 0], [1, 1, 1], false);
for (let i = 0; i < 16; i++) {
  const h = (i + 1) * (13 / 16);
  mk(new THREE.BoxGeometry(22, h, 2.5), MAT_PED, statue, [0, h / 2, 92 - i * 2.5], [0, 0, 0], [1, 1, 1], false);
}
// 4层立体雕花莲瓣（共76瓣，随唤醒化作半透明流金圣莲）
{
  const tiers = [
    { n: 22, R: 34, y: 12.5, tilt: 0.95, s: [1.18, 1.0, 1.32], off: 0.0 },
    { n: 20, R: 28, y: 15.0, tilt: 0.68, s: [1.05, 1.05, 1.18], off: 0.5 },
    { n: 18, R: 22, y: 18.2, tilt: 0.42, s: [0.92, 1.08, 1.05], off: 0.25 },
    { n: 16, R: 16.5, y: 21.5, tilt: 0.22, s: [0.78, 1.05, 0.90], off: 0.75 },
  ];
  const pGeo = lotusPetalGeo(22, 9.2, 0.36);
  for (const t of tiers) {
    for (let i = 0; i < t.n; i++) {
      const a = (i + t.off) / t.n * TAU;
      mk(pGeo, MAT_LOTUS, statue, [Math.sin(a) * t.R, t.y, Math.cos(a) * t.R], [-t.tilt, a, 0], t.s, false, 'YXZ');
    }
  }
  // 莲蓬宝台
  mk(new THREE.CylinderGeometry(15.5, 13.5, 5.5, 48), MAT_LOTUS, statue, [0, 25.8, 0], [0, 0, 0], [1, 1, 1], false);
  mk(new THREE.TorusGeometry(15.5, 0.75, 10, 48), MAT_GOLD, statue, [0, 28.4, 0], [Math.PI / 2, 0, 0], [1, 1, 1], false);
}

// --- 2. 曳地多层流仙长裙与鎏金腰封
mk(foldify(lathe([[22.5, 28], [20.5, 34], [17.2, 48], [14.0, 62], [11.4, 76], [9.8, 86], [7.2, 95]], 128), 95, 67, 1.75, 0.82, 13, -3.2), MAT_SILK, statue);
// 外层开衩飘逸纱裙（左右交叠花瓣裙摆）
mk(foldify(lathe([[24.8, 29], [21.5, 40], [17.6, 55], [14.2, 70], [11.5, 83], [8.2, 94.5]], 110, 0.38, TAU - 0.76), 95, 66, 2.1, 0.85, 9, -4.0), MAT_SILK, statue);
// 正面垂坠云锦长绶与鎏金腰封
mk(ribbonGeo([[0, 95, 5.8], [0, 82, 8.2], [-0.8, 65, 10.8], [-1.8, 46, 13.6], [-2.8, 30, 16.2]], 7.6, 60, t => t * t * 0.28, t => 0.72 + 0.38 * Math.sin(t * 2.4)), MAT_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
mk(ribbonGeo([[2.5, 94, 5.5], [6.2, 76, 8.5], [10.5, 55, 11.2], [14.8, 34, 12.8]], 2.4, 48, t => t * 0.55, t => 1 - t * 0.45), MAT_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
mk(ribbonGeo([[-2.5, 94, 5.5], [-6.5, 76, 8.5], [-11.2, 55, 10.8], [-16.2, 34, 11.5]], 2.4, 48, t => t * 0.55, t => 1 - t * 0.45), MAT_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);

// --- 3. 窈窕躯干、鎏金雕花束胸、高立领与灵枝玉叶披肩（对标参考图 step_52_shot_5）
mk(sculptTorsoGeo(false), MAT_SILK, statue);
mk(sculptTorsoGeo(true), MAT_GOLD, statue);
// 腰间雕花金环与双蝶腰佩
mk(new THREE.TorusGeometry(7.35, 0.65, 10, 56), MAT_GOLD, statue, [0, 95.5, 0], [Math.PI / 2 + 0.06, 0, 0], [1.02, 0.76, 1]);
mk(lotusPetalGeo(5.2, 3.6, 0.15), MAT_GOLD, statue, [0, 95.8, 5.6], [1.45, 0, 0], [1, 1, 1], false);
mk(new THREE.SphereGeometry(0.95, 16, 12), MAT_JADE, statue, [0, 95.4, 6.1], [0, 0, 0], [0.8, 1.1, 0.5]);
// 胸前花瓣纹金饰
for (const s of [-1, 1]) mk(lotusPetalGeo(3.4, 2.0, 0.2), MAT_GOLD, statue, [s * 0.9, 111.5, 7.6], [1.2, s * 0.45, s * -0.5], [1, 1, 1], false);
// 优雅天鹅颈 + 高立领 + 咽喉银蝶扣（精准东方美人头颈比）
mk(lathe([[4.0, 124.2], [3.35, 127.5], [3.2, 131.5]], 48), MAT_SKIN, statue);
mk(new THREE.CylinderGeometry(3.65, 4.25, 3.8, 48, 1, true, 0.36, TAU - 0.72), MAT_GOLD, statue, [0, 126.4, 0], [0, Math.PI, 0]);
for (const s of [-1, 1]) mk(lotusPetalGeo(2.0, 1.25, 0.25), MAT_GOLD, statue, [0, 126.3, 3.75], [0.2, s * 1.15, s * 0.3], [1, 1, 1], false);

// 双肩灵枝玉叶披肩（参考牧神记神女肩部枝叶银金饰）
for (const s of [-1, 1]) {
  mk(new THREE.SphereGeometry(5.6, 28, 16, 0, TAU, 0, Math.PI * 0.46), MAT_SILK, statue, [s * 9.8, 120.5, 0], [0, 0, s * -0.45], [1.15, 0.65, 1.05]);
  const twigPts = [[s * 8.5, 122.2, 2.2], [s * 12.2, 124.0, 2.8], [s * 15.6, 127.2, 2.4], [s * 18.2, 131.5, 1.6]];
  mk(tubeCurve(twigPts, 0.32, 0.08, 24, 7), MAT_GOLD, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  const leafGeo = lotusPetalGeo(2.8, 1.1, 0.22);
  for (const [lx, ly, lz, rz] of [[11.2, 123.6, 2.9, 0.6], [13.8, 125.6, 2.7, 0.9], [16.2, 128.5, 2.2, 0.4], [17.6, 130.6, 1.8, 0.8]]) {
    mk(leafGeo, MAT_GOLD, statue, [s * lx, ly, lz], [-0.4, s * 0.7, s * rz], [1, 1, 1], false);
  }
}

// --- 4. 精雕神女头部、银霜仙髻、额间花钿、金簪与披肩银丝
const head = new THREE.Group(); head.position.set(0, 133.8, 0.5); head.rotation.x = 0.06; statue.add(head);
mk(sculptGoddessHead(), MAT_HEAD, head);
// 精致柔美双耳与翠玉耳坠
for (const s of [-1, 1]) {
  mk(new THREE.SphereGeometry(1.2, 16, 12), MAT_SKIN, head, [s * 4.95, -0.3, -0.2], [0, s * -0.25, s * 0.15], [0.36, 1.12, 0.58]);
  mk(new THREE.SphereGeometry(0.42, 14, 10), MAT_JADE, head, [s * 5.1, -1.95, -0.05], [0, 0, 0], [0.72, 1.45, 0.72], false);
}
// 额间流金蝶恋花钿（落于眉心额中 y = 2.25，参考 step_52_shot_5）
for (const s of [-1, 1]) {
  mk(lotusPetalGeo(1.25, 0.72, 0.15), MAT_GOLD, head, [0, 2.35, 5.72], [0.18, s * 1.12, s * 0.35], [1, 1, 1], false);
  mk(lotusPetalGeo(0.82, 0.48, 0.15), MAT_GOLD, head, [0, 2.08, 5.76], [0.26, s * 1.35, s * 0.85], [1, 1, 1], false);
}
mk(new THREE.SphereGeometry(0.26, 12, 10), MAT_JADE, head, [0, 1.92, 5.86], [0, 0, 0], [0.8, 1.3, 0.5], false);

// 饱满银霜发顶 + 低发际线八字仙鬓 + 凌云高髻 + 垂颊龙须发缕（完美贴合 step_52_shot_5 发量与轮廓！）
{
  const capGeo = new THREE.SphereGeometry(5.85, 64, 40, 0, TAU, 0, Math.PI * 0.68);
  const cp = capGeo.attributes.position, cv = new V3();
  for (let i = 0; i < cp.count; i++) {
    cv.fromBufferAttribute(cp, i);
    const ang = Math.atan2(cv.x, cv.z);
    const wave = 0.22 * Math.sin(ang * 28 + cv.y * 0.7);
    cp.setXYZ(i, cv.x * (0.98 + wave * 0.025), cv.y * 1.12, cv.z * (1.05 + wave * 0.025));
  }
  capGeo.computeVertexNormals();
  mk(capGeo, MAT_HAIR, head, [0, 1.05, -0.42], [-0.22, 0, 0]);
  // 额顶中分无缝斜梳发束（完全闭合顶发缝，形成优雅美人尖发际线）
  for (const s of [-1, 1]) {
    mk(tubeCurve([[0, 3.75, 5.45], [s * 2.1, 3.35, 5.15], [s * 4.1, 2.05, 4.15], [s * 5.2, -0.35, 2.45], [s * 5.0, -3.2, 0.6]], 1.55, 0.85, 26, 12), MAT_HAIR, head, [0, 0, 0], [0, 0, 0], [1, 0.85, 0.82]);
    mk(tubeCurve([[0, 5.05, 4.95], [s * 2.8, 4.45, 4.35], [s * 5.1, 1.95, 2.45], [s * 5.4, -1.8, 0.2]], 1.85, 1.1, 24, 12), MAT_HAIR, head, [0, 0, 0], [0, 0, 0], [1, 0.92, 0.90]);
    mk(ribbonGeo([[s * 2.4, 3.3, 5.1], [s * 4.4, 1.0, 4.0], [s * 4.7, -2.8, 2.8], [s * 4.2, -7.8, 2.2], [s * 4.8, -12.8, 1.5]], 0.92, 36, t => t * t * 0.22, t => Math.sin(t * 2.5) * 0.62 + 0.28), MAT_HSWAY, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  }
  // 高挽双层云髻
  mk(new THREE.TorusGeometry(2.45, 1.1, 14, 36), MAT_HAIR, head, [0, 7.2, -1.5], [Math.PI / 2 - 0.32, 0, 0], [1.08, 0.9, 1.15]);
  mk(new THREE.SphereGeometry(2.2, 24, 18), MAT_HAIR, head, [0, 8.4, -1.8], [-0.28, 0, 0], [0.95, 1.15, 0.92]);
  // 髻前鎏金莲冠与横插金簪、银杏步摇
  mk(new THREE.TorusGeometry(2.65, 0.32, 10, 36, Math.PI * 1.15), MAT_GOLD, head, [0, 6.7, -1.3], [1.25, 0, -Math.PI * 0.075], [1, 1, 1], false);
  for (let i = -2; i <= 2; i++) {
    mk(lotusPetalGeo(2.1 - Math.abs(i) * 0.28, 0.88, 0.25), MAT_GOLD, head, [i * 0.72, 6.85, 1.1 - Math.abs(i) * 0.16], [-1.15, i * 0.18, 0], [1, 1, 1], false, 'YXZ');
  }
  mk(new THREE.SphereGeometry(0.42, 14, 10), MAT_JADE, head, [0, 7.35, 1.32], [0, 0, 0], [1, 1.2, 0.7], false);
  mk(tubeCurve([[-5.5, 6.4, -1.6], [0, 7.0, -1.5], [6.4, 7.5, -1.3]], 0.20, 0.07, 20, 8), MAT_GOLD, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  for (const [ox, oy, rz] of [[-5.3, 6.6, 0.5], [-6.1, 5.9, 1.1]]) mk(lotusPetalGeo(1.6, 1.25, 0.12), MAT_GOLD, head, [ox, oy, -1.5], [0.2, -0.6, rz], [1, 1, 1], false);
  // 背后如瀑银发
  mk(ribbonGeo([[0, 4.0, -5.5], [0, -5, -7.5], [0, -20, -10.0], [0, -38, -12.2], [0, -54, -14.0]], 11.6, 64, t => t * t * 0.42, t => 0.85 + 0.25 * Math.sin(t * 2.2) - 0.35 * t), MAT_HSWAY, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
}

// --- 5. 纤秀双臂、广袖与五指玉手
function buildHand(parent, side, mudra = false) {
  const palm = new THREE.Group(); parent.add(palm);
  mk(new THREE.SphereGeometry(1.45, 20, 14), MAT_SKIN, palm, [0, -1.2, 0.1], [0, 0, 0], [0.88, 1.22, 0.52]);
  // 五根纤细玉指
  const specs = mudra
    ? [ // 左手兰花托珠印：食指中指修长微舒，无名指小指轻拈
        [-1.05 * side, -0.8, 0.35, [[0, 0, 0], [-0.45 * side, -1.2, 0.85], [-0.25 * side, -2.2, 1.35]]],
        [-0.75 * side, -2.3, 0.15, [[0, 0, 0], [-0.1 * side, -1.6, 0.45], [-0.05 * side, -3.1, 0.95]]],
        [-0.22 * side, -2.5, 0.15, [[0, 0, 0], [0, -1.75, 0.42], [0, -3.35, 0.88]]],
        [0.32 * side, -2.4, 0.12, [[0, 0, 0], [0.05 * side, -1.25, 0.95], [-0.15 * side, -2.0, 1.65]]],
        [0.82 * side, -2.15, 0.08, [[0, 0, 0], [0.12 * side, -1.05, 0.82], [0.05 * side, -1.85, 1.45]]],
      ]
    : [ // 右手轻握翠玉神剑
        [-1.05 * side, -0.9, 0.35, [[0, 0, 0], [-0.3 * side, -1.1, 1.15], [0.35 * side, -1.6, 1.65]]],
        [-0.75 * side, -2.2, 0.15, [[0, 0, 0], [0, -1.1, 1.25], [0, -0.6, 2.25]]],
        [-0.22 * side, -2.35, 0.15, [[0, 0, 0], [0, -1.15, 1.3], [0, -0.6, 2.3]]],
        [0.32 * side, -2.3, 0.12, [[0, 0, 0], [0, -1.1, 1.25], [0, -0.55, 2.2]]],
        [0.82 * side, -2.1, 0.08, [[0, 0, 0], [0, -0.95, 1.1], [0, -0.45, 1.95]]],
      ];
  for (const [fx, fy, fz, pts] of specs) {
    mk(tubeCurve(pts.map(([px, py, pz]) => [fx + px, fy + py, fz + pz]), 0.34, 0.18, 12, 8), MAT_SKIN, palm, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  }
  return palm;
}
function buildGoddessArm(side, mudra = false) {
  const shoulder = new THREE.Group(); shoulder.position.set(10.8 * side, 120.2, 0); shoulder.rotation.order = 'YXZ'; statue.add(shoulder);
  mk(new THREE.CapsuleGeometry(2.65, 18.5, 8, 20), MAT_SILK, shoulder, [0, -11.5, 0]);
  const elbow = new THREE.Group(); elbow.position.set(0, -21.5, 0); shoulder.add(elbow);
  mk(new THREE.CylinderGeometry(2.45, 1.85, 19.5, 20), MAT_SKIN, elbow, [0, -10.5, 0]);
  mk(new THREE.TorusGeometry(2.05, 0.34, 8, 28), MAT_GOLD, elbow, [0, -18.6, 0], [Math.PI / 2, 0, 0], [1, 1, 1], false);
  mk(immortalSleeveGeo(), MAT_SWAY, elbow, [0, 1.2, 0], [0, 0, 0], [1, 1, 1], false);
  const wrist = new THREE.Group(); wrist.position.set(0, -20.2, 0); elbow.add(wrist);
  const hand = buildHand(wrist, side, mudra);
  return { shoulder, elbow, wrist, hand };
}
const armR = buildGoddessArm(-1, false); // 右手持翠玉鎏金神剑（向外侧舒展，绝不遮挡神女容颜）
const armL = buildGoddessArm(1, true);   // 左手向外侧兰花托珠（参考 step_18_shot_5 / step_16_shot_5）
armL.shoulder.rotation.set(-0.55, 0.38, 0.58);
armL.elbow.rotation.x = -1.18;
armL.wrist.rotation.set(-0.35, 0, -0.25);

// 左手掌心悬浮翠玉神珠（致敬参考视频 step_18_shot_5 / ref_sheet_1 #2）
const spiritOrb = new THREE.Group();
spiritOrb.position.set(0, -4.6, 3.6);
armL.wrist.add(spiritOrb);
const orbCore = mk(new THREE.SphereGeometry(2.15, 28, 20), MAT_JADE, spiritOrb, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
const uOrbGlow = { value: 0 };
const orbHalo = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uAmp: uOrbGlow }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uTime, uAmp; varying vec2 vUv;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
      float g = exp(-r * 4.2) * 0.55 + smoothstep(0.025, 0.0, abs(r - 0.52)) * 0.55 * (0.6 + 0.4 * sin(a * 5.0 - uTime * 3.0));
      vec3 c = mix(vec3(0.18, 0.92, 0.65), vec3(1.0, 0.88, 0.58), exp(-r * 4.0));
      gl_FragColor = vec4(c * g * uAmp * 0.85, 1.0); }`,
}));
spiritOrb.add(orbHalo);

// --- 6. 翠玉鎏金神剑 + 碧玉长流苏（融合持剑核心交互与参考视频帝王绿金饰法器美学）
const sword = new THREE.Group();
sword.position.set(0, -1.6, 1.15); sword.rotation.x = Math.PI / 2;
armR.wrist.add(sword);
// 翠玉竹节金箍剑柄
mk(new THREE.CylinderGeometry(0.95, 1.02, 16, 16), MAT_JADE, sword, [0, 0, 0]);
for (const y of [-6, -2, 2, 6]) mk(new THREE.TorusGeometry(1.06, 0.22, 8, 24), MAT_GOLD, sword, [0, y, 0], [Math.PI / 2, 0, 0], [1, 1, 1], false);
// 剑首鎏金云冠 + 帝王绿宝珠 + 飘逸碧玉长穗（参考 step_16_shot_2 / step_18_shot_6）
mk(new THREE.SphereGeometry(1.85, 20, 14), MAT_GOLD, sword, [0, -9.2, 0], [0, 0, 0], [1.1, 1.25, 0.85]);
mk(new THREE.SphereGeometry(1.35, 18, 14), MAT_JADE, sword, [0, -11.2, 0], [0, 0, 0], [0.95, 1.35, 0.75]);
const swordTassel = mk(ribbonGeo([[0, -12.5, 0], [1.8, -19, -2.5], [4.5, -27, -6.0], [8.2, -36, -8.5]], 3.2, 42, t => 0.15 + t * 0.95, t => 0.35 + Math.sin(t * 2.5) * 0.85), MAT_JSWAY, sword, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
// 鎏金凤翼莲花剑格
mk(new THREE.BoxGeometry(7.2, 2.2, 2.8), MAT_GOLD, sword, [0, 8.8, 0]);
for (const s of [-1, 1]) {
  mk(tubeCurve([[s * 2.5, 8.6, 0], [s * 6.8, 10.2, 0], [s * 10.6, 13.4, 0]], 1.15, 0.18, 18, 8), MAT_GOLD, sword, [0, 0, 0], [0, 0, 0], [1, 1, 0.62]);
  mk(tubeCurve([[s * 2.2, 8.2, 0], [s * 5.4, 7.2, 0], [s * 7.5, 5.2, 0]], 0.72, 0.14, 14, 8), MAT_GOLD, sword, [0, 0, 0], [0, 0, 0], [1, 1, 0.55]);
}
mk(new THREE.SphereGeometry(1.55, 18, 14), MAT_JADE, sword, [0, 9.0, 1.35], [0, 0, 0], [0.9, 1.35, 0.55]);
mk(new THREE.SphereGeometry(1.55, 18, 14), MAT_JADE, sword, [0, 9.0, -1.35], [0, 0, 0], [0.9, 1.35, 0.55]);
// 纤长菱形翠玉流金神剑身
mk(lathe([[2.65, 10.2], [2.42, 38], [2.05, 68], [1.45, 84], [0.01, 95]], 4), MAT_JADE, sword, [0, 0, 0], [0, Math.PI / 4, 0], [1, 1, 0.22]);
// 剑脊金线
mk(lathe([[0.75, 10.5], [0.55, 72], [0.01, 92]], 4), MAT_GOLD, sword, [0, 0, 0], [0, Math.PI / 4, 0], [1, 1, 0.28], false);
const BLADE_BASE = new V3(0, 11, 0), BLADE_TIP = new V3(0, 95, 0);

// --- 7. 飞天仙姿飘带（环绕神女背后的灵动披帛）
mk(ribbonGeo([[-10, 121, -4], [-24, 136, -12], [-28, 156, -18], [0, 168, -21], [28, 156, -18], [24, 136, -12], [10, 121, -4]], 3.8, 160, t => Math.sin(t * Math.PI) * 0.42), MAT_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
mk(ribbonGeo([[11, 119, -4], [26, 102, -10], [34, 78, -4], [32, 52, 8], [42, 30, 2], [54, 14, -12]], 4.6, 150, t => Math.max(0, t - 0.18) * 1.15, t => 1 - t * 0.35), MAT_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
mk(ribbonGeo([[-11, 119, -4], [-26, 102, -10], [-34, 78, -4], [-32, 52, 8], [-42, 30, 2], [-54, 14, -12]], 4.6, 150, t => Math.max(0, t - 0.18) * 1.15, t => 1 - t * 0.35), MAT_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);

/* 神女挥剑优雅姿态关键帧 */
const POSES = {
  rest:   { sx: -0.28, sy: -0.24, sz: -0.32, ex: -1.16, wx: 0.18 },
  raise:  { sx: -2.72, sy: 0.22,  sz: -0.28, ex: -0.28, wx: 1.08 },
  slash:  { sx: -0.72, sy: 0.98,  sz: 0.24,  ex: -0.22, wx: 1.48 },
  point:  { sx: -2.28, sy: -0.08, sz: -0.18, ex: -0.10, wx: 1.54 },
  gather: { sx: -2.96, sy: 0.0,   sz: -0.06, ex: 0.0,   wx: 1.56 },
};
const POSE_KEYS = [[0, 'rest'], [8.8, 'rest'], [10.0, 'raise'], [10.5, 'slash'], [10.9, 'slash'], [12.0, 'point'], [15.0, 'point'], [15.9, 'gather'], [18.4, 'gather'], [20.4, 'rest']];
const curPose = { ...POSES.rest };
function poseAt(t) {
  if (t < 0) return POSES.rest;
  for (let i = 0; i < POSE_KEYS.length - 1; i++) {
    const [t0, a] = POSE_KEYS[i], [t1, b] = POSE_KEYS[i + 1];
    if (t >= t0 && t < t1) {
      let u = (t - t0) / (t1 - t0);
      u = (a === 'raise' && b === 'slash') ? u * u * (3 - 2 * u) : easeIO(u);
      for (const k in curPose) curPose[k] = lerp(POSES[a][k], POSES[b][k], u);
      return curPose;
    }
  }
  return POSES.rest;
}
function applyPose(p) {
  armR.shoulder.rotation.set(p.sx, p.sy, p.sz);
  armR.elbow.rotation.x = p.ex;
  armR.wrist.rotation.x = p.wx;
}
applyPose(POSES.rest);

/* =========================================================
   宏大场景：牧神记神女关幽夜星穹 · 金莲镜水古坛 · 残殿巨像
   ========================================================= */
const sky = new THREE.Mesh(new THREE.SphereGeometry(15000, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { uTime: U.uTime, uDivine: U.uDivine },
  vertexShader: `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0); gl_Position=p.xyww; }`,
  fragmentShader: `uniform float uTime, uDivine; varying vec3 vDir; ${NOISE}
  void main(){
    vec3 d = normalize(vDir); float h = d.y;
    // 幽邃青黛星夜（始终保持深邃夜空，烘托七彩霓虹神晕与金翠万剑，对标 step_18_shot_5/6）
    vec3 top = vec3(0.008, 0.020, 0.038), mid = vec3(0.022, 0.058, 0.088), hor = vec3(0.065, 0.115, 0.135), low = vec3(0.028, 0.062, 0.086);
    vec3 col = mix(hor, mid, smoothstep(0.0, 0.28, h));
    col = mix(col, top, smoothstep(0.28, 0.85, h));
    col = mix(col, low, smoothstep(0.0, -0.06, h));
    vec3 gd = normalize(vec3(-0.35, 0.10, -1.0)); float g = max(dot(d, gd), 0.0);
    col += vec3(0.85, 0.56, 0.26) * pow(g, 9.0) * (0.22 + 0.25 * uDivine);
    // 皎洁清月
    vec3 md = normalize(vec3(0.55, 0.44, -0.71)); float mm = dot(d, md);
    float moon = smoothstep(0.9994, 0.99955, mm);
    col = mix(col, vec3(0.86, 0.90, 0.88) * (0.88 + 0.12 * snoise(d * 160.0)), moon);
    col += vec3(0.28, 0.48, 0.52) * pow(max(mm, 0.0), 260.0) * 0.45;
    // 青碧星云流霭
    float n = fbm(d * 2.8 + vec3(0.0, 0.0, uTime * 0.004));
    col += vec3(0.06, 0.20, 0.24) * smoothstep(0.0, 0.82, n) * smoothstep(0.05, 0.55, h) * 0.65;
    // 繁星闪烁
    vec3 sd = d * 270.0; vec3 cell = floor(sd); vec3 hh = hash3(cell);
    float star = step(0.976, hh.x) * smoothstep(0.11, 0.0, length(fract(sd) - 0.5 - (hh - 0.5) * 0.6));
    col += vec3(0.85, 0.95, 0.95) * star * smoothstep(0.08, 0.42, h) * (0.55 + 0.45 * sin(uTime * 2.0 + hh.y * 60.0)) * 1.25;
    col += vec3(0.95, 0.75, 0.38) * uDivine * 0.10 * smoothstep(0.65, 0.0, h);
    gl_FragColor = vec4(col, 1.0);
  }`,
}));
sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

const clouds = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000, 1, 1), new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uDivine: U.uDivine },
  vertexShader: `varying vec3 vWP; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vWP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime, uDivine; varying vec3 vWP; ${NOISE}
  void main(){
    vec2 p = vWP.xz * 0.0016;
    float n = fbm(vec3(p + vec2(uTime * 0.004, 0.0), uTime * 0.01));
    float n2 = fbm(vec3(p * 3.2 - vec2(uTime * 0.007, 0.0), 3.0));
    float c = smoothstep(-0.35, 0.75, n * 0.7 + n2 * 0.45);
    vec3 dark = vec3(0.018, 0.036, 0.052), lit = vec3(0.09, 0.15, 0.17);
    vec3 col = mix(dark, lit, c);
    col += vec3(0.95, 0.72, 0.32) * uDivine * 0.22 * c * exp(-length(vWP.xz) / 1100.0);
    float d = length(vWP.xz - cameraPosition.xz);
    col = mix(col, vec3(0.028, 0.062, 0.086), clamp(1.0 - exp(-d * 0.00042), 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }`,
}));
clouds.rotation.x = -Math.PI / 2; clouds.position.y = -150; scene.add(clouds);

// 镜水金莲古石祭坛地面（含点击泛起金翠神纹涟漪）
const groundWaves = Array.from({ length: 8 }, () => new THREE.Vector4());
const groundMat = new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uDivine: U.uDivine, uWaves: { value: groundWaves }, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSkyCol: U.uSkyCol, uFogCol: U.uFogCol, uFogDensity: U.uFogDensity },
  vertexShader: `varying vec3 vWP; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vWP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime, uDivine; uniform vec4 uWaves[8]; uniform vec3 uSunDir, uSunCol, uSkyCol; varying vec3 vWP; ${NOISE} ${FOGF}
  void main(){
    vec2 p = vWP.xz; float r = length(p); float a = atan(p.y, p.x);
    float edgeN = snoise(vec3(p * 0.02, 0.0)) * 14.0;
    if(r > 430.0 + edgeN) discard;
    float n1 = fbm(vec3(p * 0.032, 1.0)); float n2 = snoise(vec3(p * 0.35, 2.0));
    float ringW = 9.5; float rr = r / ringW; float ri = floor(rr);
    float cnt = max(8.0, floor(ri * 6.2832 * ringW / 12.0));
    float aa = (a / 6.2832 + 0.5) * cnt + hash3(vec3(ri)).x * 3.0;
    float grout = max(smoothstep(0.45, 0.5, abs(fract(rr) - 0.5)), smoothstep(0.46, 0.5, abs(fract(aa) - 0.5)));
    float tint = 0.88 + 0.22 * hash3(vec3(ri, floor(aa), 0.0)).x;
    vec3 base = vec3(0.14, 0.18, 0.20) * tint * (0.82 + 0.32 * n1) + 0.015 * n2;
    // 镜水薄雾倒影与金沙雾气（呼应参考视频金雾莲池）
    float puddle = smoothstep(0.05, 0.65, n1 + 0.25 * sin(r * 0.06 - uTime * 0.4));
    base = mix(base, vec3(0.08, 0.16, 0.18), puddle * 0.55);
    base *= 1.0 - grout * 0.5;

    // 莲花阵纹与古篆圈
    float lotusPet = abs(sin(a * 12.0));
    float rings = smoothstep(1.2, 0.0, abs(r - (88.0 + lotusPet * 8.0))) + smoothstep(0.9, 0.0, abs(r - 104.0)) + smoothstep(1.4, 0.0, abs(r - 182.0)) + smoothstep(1.0, 0.0, abs(r - 202.0));
    float ca = a / 6.2832 * 72.0; float rc = (r - 186.0) / 4.0;
    float runes = step(0.45, hash3(vec3(floor(ca), floor(rc), 5.0)).x) * step(186.0, r) * step(r, 198.0) * step(0.2, fract(ca)) * step(0.18, fract(rc));
    float engr = clamp(rings + runes, 0.0, 1.0);
    base *= 1.0 - engr * 0.42;

    vec3 col = base * (uSunCol * max(uSunDir.y, 0.0) * 0.85 + uSkyCol * 1.05);
    vec3 gold = vec3(1.0, 0.78, 0.36);
    vec3 jade = vec3(0.25, 0.92, 0.68);
    // 觉醒时地面漫起鎏金云雾（参考 ref_sheet_0 #7 #9）
    float goldMist = (0.55 + 0.45 * fbm(vec3(p * 0.018 + vec2(uTime * 0.04, -uTime * 0.03), uTime * 0.08))) * exp(-r / 220.0);
    col += gold * uDivine * (goldMist * 0.52 + engr * 1.15 * (0.6 + 0.4 * sin(uTime * 2.2 - r * 0.05)));

    for(int i = 0; i < 8; i++){
      vec4 w = uWaves[i]; if(w.w <= 0.0) continue;
      float d = length(p - w.xy) - w.z; float wid = 3.0 + w.z * 0.035;
      float band = exp(-d * d / (wid * wid));
      float trail = d < 0.0 ? exp(d / (wid * 5.0)) * 0.28 : 0.0;
      vec3 wc = mix(gold, jade, 0.35);
      col += (wc * band * 2.2 + gold * trail + vec3(1.0, 0.95, 0.8) * band * band * 1.3 + wc * engr * (band + trail) * 2.6) * w.w;
    }
    col = applyFog(col, vWP);
    gl_FragColor = vec4(col, 1.0);
  }`,
});
const ground = new THREE.Mesh(new THREE.CircleGeometry(445, 160), groundMat);
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const envMat = new THREE.MeshStandardMaterial({ color: 0x3b4b4e, roughness: 0.92, flatShading: true });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x1c282e, roughness: 0.98, flatShading: true, side: THREE.DoubleSide });

// 悬崖基座与远方奇峰
const cliffGeo = new THREE.CylinderGeometry(432, 250, 300, 64, 10, true);
{ const pos = cliffGeo.attributes.position, v = new V3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const a = Math.atan2(v.x, v.z);
    const k = 1 + 0.06 * Math.sin(a * 17 + v.y * 0.05) + 0.05 * Math.sin(a * 41 - v.y * 0.11);
    pos.setXYZ(i, v.x * k, v.y, v.z * k); }
  cliffGeo.computeVertexNormals(); }
const cliff = new THREE.Mesh(cliffGeo, darkMat); cliff.position.y = -150.5; scene.add(cliff);

for (let i = 0; i < 22; i++) {
  const a = i / 22 * TAU + rand() * 0.2, R = 1750 + rand() * 1700, h = 620 + rand() * 1150, r = 300 + rand() * 450;
  const g = new THREE.ConeGeometry(r, h, 9, 8); rockify(g, 0.18, 1.6);
  const m = new THREE.Mesh(g, darkMat); m.position.set(Math.sin(a) * R, -200 + h / 2, Math.cos(a) * R); m.rotation.y = rand() * TAU; scene.add(m);
}

// 神女关东方古殿残垣飞檐剪影与远古神女守望巨像（呼应参考视频神城古建与众神女像）
function buildAncientGate(x, z, scale, rotY) {
  const g = new THREE.Group();
  const add = (geo, p, r = [0, 0, 0], s = [1, 1, 1]) => { const m = new THREE.Mesh(geo, darkMat); m.position.set(...p); m.rotation.set(...r); m.scale.set(...s); g.add(m); };
  add(new THREE.CylinderGeometry(3.2, 3.6, 78, 12), [-28, 39, 0]);
  add(new THREE.CylinderGeometry(3.2, 3.6, 78, 12), [28, 39, 0]);
  add(new THREE.CylinderGeometry(2.4, 2.8, 56, 12), [-52, 28, 0]);
  add(new THREE.CylinderGeometry(2.4, 2.8, 56, 12), [52, 28, 0]);
  add(new THREE.BoxGeometry(122, 5, 8), [0, 54, 0]);
  add(new THREE.BoxGeometry(74, 6, 9), [0, 76, 0]);
  // 飞檐翘角屋顶
  for (const [ry, w, d] of [[82, 46, 18], [60, 72, 16]]) {
    const roof = new THREE.ConeGeometry(w, 13, 4);
    const rp = roof.attributes.position;
    for (let i = 0; i < rp.count; i++) if (rp.getY(i) < 0) rp.setY(i, rp.getY(i) + Math.pow(Math.hypot(rp.getX(i), rp.getZ(i)) / w, 2) * 5.5);
    roof.computeVertexNormals();
    add(roof, [0, ry + 5, 0], [0, Math.PI / 4, 0], [1.25, 1, d / w * 1.4]);
  }
  g.position.set(x, 0, z); g.scale.setScalar(scale); g.rotation.y = rotY; scene.add(g);
}
buildAncientGate(0, -385, 1.35, 0);
buildAncientGate(-330, -205, 1.05, 0.95);
buildAncientGate(330, -205, 1.05, -0.95);

function farGoddessSilhouette(x, z, h, rotY) {
  const g = new THREE.Group(); const b = -150 - h * 0.1;
  const add = (geo, p, s = [1, 1, 1]) => { const m = new THREE.Mesh(geo, darkMat); m.position.set(...p); m.scale.set(...s); g.add(m); };
  add(new THREE.ConeGeometry(h * 0.16, h * 0.58, 12), [0, b + h * 0.29, 0]);
  add(new THREE.CylinderGeometry(h * 0.075, h * 0.055, h * 0.22, 10), [0, b + h * 0.65, 0]);
  add(new THREE.SphereGeometry(h * 0.05, 12, 10), [0, b + h * 0.82, 0], [0.85, 1.15, 0.9]);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(h * 0.13, h * 0.005, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.95, 0.82) }));
  halo.position.set(0, b + h * 0.80, -h * 0.04); g.add(halo);
  g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
}
farGoddessSilhouette(-2150, -1950, 820, 0.7);
farGoddessSilhouette(2280, -1650, 740, -0.8);
farGoddessSilhouette(320, -2950, 1050, 0.05);

// 环坛残柱与浮空灵石
const pillarMat = new THREE.MeshStandardMaterial({ color: 0x39494c, roughness: 0.92 });
for (let i = 0; i < 12; i++) {
  const a = i / 12 * TAU + 0.26, R = 342;
  if (Math.cos(a) < -0.78) continue; // 留出正后方古牌楼视野
  const h = 75 + rand() * 105, broken = rand() < 0.45;
  const g = new THREE.Group(); g.position.set(Math.sin(a) * R, 0, Math.cos(a) * R); scene.add(g);
  const add = (geo, p, r = [0, 0, 0]) => { const m = new THREE.Mesh(geo, pillarMat); m.position.set(...p); m.rotation.set(...r); g.add(m); };
  add(new THREE.BoxGeometry(24, 6, 24), [0, 3, 0]);
  add(new THREE.CylinderGeometry(7.2, 8.6, h, 16, 1), [0, h / 2 + 6, 0]);
  if (!broken) add(new THREE.BoxGeometry(20, 5, 20), [0, h + 8.5, 0]);
}
const floaters = [];
for (let i = 0; i < 24; i++) {
  const r = 7 + rand() * 32;
  const g = rockify(new THREE.IcosahedronGeometry(r, 1), 0.22, 1.4, v => { v.y *= v.y > 0 ? 0.38 : 1.7; });
  const m = new THREE.Mesh(g, envMat);
  const a = rand() * TAU, R = 460 + rand() * 680;
  m.position.set(Math.sin(a) * R, 55 + rand() * 360, Math.cos(a) * R); m.rotation.y = rand() * TAU;
  m.userData = { y0: m.position.y, ph: rand() * TAU, sp: 0.2 + rand() * 0.28 };
  scene.add(m); floaters.push(m);
}

// 广场浮水金莲灯群（共36朵金色发光小莲台，致敬参考视频 ref_sheet_0 #7 #9）+ 巨物参照朝圣者
const lanternPos = [];
const miniLotusMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 0.92, 0.42) });
{
  const miniPetal = lotusPetalGeo(3.4, 1.5, 0.35);
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const g = miniPetal.clone();
    g.rotateX(-0.55); g.rotateY(i / 8 * TAU);
    parts.push(g);
  }
  const oneLotus = mergeGeometries(parts);
  const lotuses = new THREE.InstancedMesh(oneLotus, miniLotusMat, 36);
  const mtx = new THREE.Matrix4();
  for (let i = 0; i < 36; i++) {
    const ring = i < 18 ? 106 : 168 + (i % 3) * 18;
    const a = (i < 18 ? i / 18 : (i - 18) / 18) * TAU + (i % 2) * 0.08;
    const x = Math.sin(a) * ring, z = Math.cos(a) * ring;
    const sc = 0.85 + (i % 3) * 0.22;
    mtx.makeRotationY(a).scale(new V3(sc, sc, sc)).setPosition(x, 0.2, z);
    lotuses.setMatrixAt(i, mtx);
    lanternPos.push(x, 1.5, z);
  }
  scene.add(lotuses);

  // 朝圣小人剪影（高1.65米，与百丈神女形成强烈巨物压迫感）
  const pilgrimMat = new THREE.MeshStandardMaterial({ color: 0x10181d, roughness: 1 });
  const spots = [[-5, 0, 114, 1, 0], [4.5, 0, 118, 0.7, 0.2], [9, 0, 112, 1, -0.2], [-2.5, 9.8, 72, 1, 0], [26, 0, 136, 1, 0.4], [-22, 0, 130, 0.72, -0.3], [0.5, 0, 145, 1, 0], [-14, 0, 124, 0.95, 0.15], [16, 0, 126, 0.92, -0.18]];
  for (const [x, y, z, k, ry] of spots) {
    const g = new THREE.Group();
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.38 * k, 8), pilgrimMat); robe.position.y = 0.69 * k; g.add(robe);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), pilgrimMat); hd.position.y = 1.38 * k + 0.12; g.add(hd);
    g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
  }
}

/* 光照 */
const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.90, 0.76), 1.45); sun.position.copy(U.uSunDir.value).multiplyScalar(1000); scene.add(sun);
const hemi = new THREE.HemisphereLight(new THREE.Color(0.24, 0.42, 0.50), new THREE.Color(0.16, 0.12, 0.08), 0.65); scene.add(hemi);
const godLight = new THREE.PointLight(new THREE.Color(1.0, 0.82, 0.48), 0, 900, 0); godLight.position.set(0, 125, 28); scene.add(godLight);

/* =========================================================
   粒子：金翠灵尘与莲灯微芒
   ========================================================= */
const PR = { value: renderer.getPixelRatio() * innerHeight / 900 };
{
  const n = Math.floor(2600 * Q), pos = new Float32Array(n * 3), sd = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = rand() * TAU, r = 24 + Math.sqrt(rand()) * 420; pos.set([Math.sin(a) * r, rand() * 340, Math.cos(a) * r], i * 3); sd.set([rand(), rand(), rand()], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uDivine: U.uDivine, uPR: PR }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 aSeed; uniform float uTime, uDivine, uPR; varying float vA; varying float vMix;
      void main(){ vec3 p = position; float H = 340.0;
        float y = mod(p.y + uTime * (2.8 + aSeed.x * 6.5) * (1.0 + uDivine * 1.5), H);
        float sw = uDivine * 0.42 * sin(uTime * 0.3 + aSeed.z * 6.28);
        float c = cos(sw), s = sin(sw);
        vec3 wp = vec3(p.x * c - p.z * s + sin(uTime * 0.3 + aSeed.z * 10.0) * 6.0, y, p.x * s + p.z * c + cos(uTime * 0.27 + aSeed.x * 10.0) * 6.0);
        vec4 mv = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mv;
        float tw = 0.5 + 0.5 * sin(uTime * (1.0 + aSeed.y * 3.0) + aSeed.x * 40.0);
        vA = tw * smoothstep(0.0, 28.0, y) * smoothstep(H, H - 60.0, y) * (0.38 + uDivine * 0.48);
        vMix = aSeed.z;
        gl_PointSize = (1.5 + aSeed.y * 2.5) * (1.0 + uDivine * 0.38) * uPR * 420.0 / -mv.z; }`,
    fragmentShader: `varying float vA; varying float vMix; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); vec3 c = mix(vec3(1.0, 0.78, 0.38), vec3(0.32, 0.96, 0.74), step(0.62, vMix)); gl_FragColor = vec4(c * a * vA * 2.0, 1.0); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
}
{
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lanternPos, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uPR: PR }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime, uPR; varying float vA; void main(){ vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; vA = 0.78 + 0.22 * sin(uTime * 5.0 + position.x * 2.3); gl_PointSize = uPR * 950.0 / -mv.z; }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vec3(1.0, 0.76, 0.35) * a * vA * 1.4, 1.0); }`,
  });
  scene.add(new THREE.Points(g, m));
}

/* =========================================================
   石壳崩碎（InstancedMesh）与灵尘
   ========================================================= */
function meshArea(m) {
  const g = m.geometry, pos = g.attributes.position, idx = g.index, a = new V3(), b = new V3(), c = new V3();
  let area = 0; const n = idx ? idx.count / 3 : pos.count / 3;
  for (let i = 0; i < n; i++) {
    const i0 = idx ? idx.getX(i * 3) : i * 3, i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1, i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
    a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
    area += b.sub(a).cross(c.sub(a)).length() * 0.5;
  }
  return area;
}
function revealFieldCPU(p) {
  const d = clamp(Math.hypot(p.x, p.y - 122, p.z - 6) / 138, 0, 1);
  const w = 0.5 + 0.5 * Math.sin(p.x * 0.14 + p.y * 0.08) * Math.sin(p.y * 0.12 - p.z * 0.16);
  return d * 0.82 + w * 0.18;
}
scene.updateMatrixWorld(true);
const surf = (() => {
  const areas = sampleMeshes.map(meshArea); const total = areas.reduce((a, b) => a + b, 0);
  const cum = []; let acc = 0; for (const a of areas) { acc += a / total; cum.push(acc); }
  const samplers = sampleMeshes.map(m => new MeshSurfaceSampler(m).build());
  const p = new V3(), n = new V3();
  return () => {
    const r = rand(); let k = cum.findIndex(c => c >= r); if (k < 0) k = cum.length - 1;
    samplers[k].sample(p, n); const m = sampleMeshes[k];
    return { p: p.clone().applyMatrix4(m.matrixWorld), n: n.clone().transformDirection(m.matrixWorld) };
  };
})();

const SHARD_N = Math.floor(950 * Q);
const shardGeo = rockify(new THREE.IcosahedronGeometry(1, 0), 0.34, 2.2);
const shardMat = new THREE.MeshStandardMaterial({ color: 0x485c5e, roughness: 0.94, flatShading: true, emissive: new THREE.Color(0.85, 0.72, 0.35), emissiveIntensity: 0 });
const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, SHARD_N);
shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); shardMesh.frustumCulled = false; scene.add(shardMesh);
const shards = [];
for (let i = 0; i < SHARD_N; i++) {
  const { p, n } = surf();
  // 碎石向外远远扩散为环坛浮空碎石带（72..175m），完全不遮挡神女真身与面容
  const out = new V3(p.x, 0, p.z); if (out.lengthSq() < 1) out.set(rand() - 0.5, 0, rand() - 0.5); out.normalize();
  if (Math.abs(out.x) < 0.52 && out.z > -0.1) { out.x = (i % 2 ? 1 : -1) * (0.72 + rand() * 0.28); out.z *= 0.35; out.normalize(); }
  const d = out.multiplyScalar(0.85).add(n.multiplyScalar(0.35)).add(new V3((rand() - 0.5) * 0.35, rand() * 0.45 - 0.05, (rand() - 0.65) * 0.35)).normalize();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * TAU, rand() * TAU, rand() * TAU));
  const s = 0.85 + Math.pow(rand(), 2.2) * 3.0;
  shards.push({ o: p, d, g: revealFieldCPU(p), D: 72 + rand() * 105, w: (rand() - 0.5) * 0.25, ph: rand() * TAU, fall: rand() < 0.38,
    q, axis: new V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), spin: 0.5 + rand() * 2.4,
    sc: new V3(s * (0.6 + rand() * 0.75), s * (0.38 + rand() * 0.55), s * (0.6 + rand() * 0.75)), rel: false, rt: 0 });
}
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
for (let i = 0; i < SHARD_N; i++) shardMesh.setMatrixAt(i, ZERO_M);

const SHAT_S = 2.4, SHAT_E = 5.4;
const DUST_N = Math.floor(2400 * Q);
const dustU = { uDustT: { value: -1 }, uDur: { value: SHAT_E - SHAT_S }, uPR: PR };
{
  const pos = new Float32Array(DUST_N * 3), vel = new Float32Array(DUST_N * 3), gg = new Float32Array(DUST_N);
  for (let i = 0; i < DUST_N; i++) {
    const { p, n } = surf(); pos.set([p.x, p.y, p.z], i * 3);
    vel.set([n.x + (rand() - 0.5) * 0.8, n.y + rand() * 0.6, n.z + (rand() - 0.5) * 0.8], i * 3);
    gg[i] = (revealFieldCPU(p) + 0.12) / 1.24 + rand() * 0.05;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aV', new THREE.BufferAttribute(vel, 3)); g.setAttribute('aG', new THREE.BufferAttribute(gg, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: dustU, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 aV; attribute float aG; uniform float uDustT, uDur, uPR; varying float vA; varying float vH;
      void main(){ float t = uDustT - aG * uDur; float life = 4.6;
        if(uDustT < 0.0 || t < 0.0 || t > life){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
        vec3 wp = position + aV * (1.0 - exp(-t * 1.5)) * 30.0 + vec3(0.0, t * 2.8, 0.0);
        vec4 mv = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mv;
        vA = smoothstep(0.0, 0.25, t) * (1.0 - t / life) * 0.45; vH = exp(-t * 2.2);
        gl_PointSize = (5.0 + t * 6.5) * uPR * 280.0 / -mv.z; }`,
    fragmentShader: `varying float vA; varying float vH; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; vec3 c = mix(vec3(0.38, 0.48, 0.48), vec3(1.1, 0.92, 0.52), vH); gl_FragColor = vec4(c, a); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
}

/* =========================================================
   牧神记标志性七彩霓虹金晕 · 竖排古篆招魂铭文 · 神波 · 剑气
   ========================================================= */
const uHalo = { value: 0 }, uPillar = { value: 0 };
const additive = (uniforms, fs, vs = null, side = THREE.DoubleSide) => new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side,
  vertexShader: vs || `varying vec2 vUv; varying vec3 vWP; varying vec3 vN; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vWP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: fs,
});

// 1) 七彩霓虹暖金圆晕 + 双层纤细鎏金神环（精确还原 step_18_shot_5 / step_18_shot_6 神女背光！）
const haloMesh = new THREE.Mesh(new THREE.PlaneGeometry(175, 175), additive({ uTime: U.uTime, uHalo }, `uniform float uTime, uHalo; varying vec2 vUv; ${NOISE}
  float h1(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec3 spectral(float t){
    // 暖金核心 -> 柔粉 -> 帝王翠青 -> 幽碧天青（牧神记虹彩神晕）
    vec3 c0 = vec3(1.00, 0.84, 0.46);
    vec3 c1 = vec3(0.98, 0.62, 0.56);
    vec3 c2 = vec3(0.32, 0.92, 0.68);
    vec3 c3 = vec3(0.16, 0.58, 0.72);
    if(t < 0.35) return mix(c0, c1, t / 0.35);
    if(t < 0.70) return mix(c1, c2, (t - 0.35) / 0.35);
    return mix(c2, c3, clamp((t - 0.70) / 0.30, 0.0, 1.0));
  }
  void main(){
    vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
    if(r > 1.0) discard;
    // 中心柔暖金辉（不刺眼不过曝，衬托神女面部轮廓）
    vec3 col = vec3(1.0, 0.82, 0.44) * exp(-r * 3.6) * 0.42;
    // 外围七彩霓虹柔雾带（r = 0.50 .. 0.92）
    float band = exp(-pow((r - 0.70) / 0.19, 2.0)) * (0.82 + 0.18 * sin(a * 3.0 + uTime * 0.5));
    col += spectral(clamp((r - 0.46) / 0.44, 0.0, 1.0)) * band * 0.52;
    // 双道极纤细鎏金神环（参考 step_18_shot_6）
    float ring1 = smoothstep(0.0085, 0.0, abs(r - 0.48)) * 1.25;
    float ring2 = smoothstep(0.0065, 0.0, abs(r - 0.53)) * 0.85;
    // 莲瓣曼陀罗暗纹与流转古篆
    float pet = abs(sin(a * 12.0 + uTime * 0.08));
    float lotusLine = smoothstep(0.008, 0.0, abs(r - (0.55 + 0.045 * pet))) * 0.48;
    float a2 = a - uTime * 0.06; float ra = (a2 / 6.2832 + 0.5) * 44.0; float cell = floor(ra);
    float lx = fract(ra), ly = (r - 0.61) / 0.075;
    float glyph = step(0.5, h1(vec2(cell, floor(lx * 3.0) + floor(ly * 4.0) * 3.0))) * step(0.18, fract(lx * 3.0)) * step(0.18, fract(ly * 4.0));
    float runes = glyph * step(0.61, r) * step(r, 0.685) * step(0.15, lx) * step(lx, 0.85) * 0.55;

    col += vec3(1.0, 0.88, 0.58) * (ring1 + ring2 + lotusLine + runes);
    col *= smoothstep(1.0, 0.90, r);
    gl_FragColor = vec4(col * uHalo * 1.05, 1.0);
  }`));
haloMesh.position.set(0, 134, -22); statue.add(haloMesh);

// 远景柔和瑞芒
const haloBig = new THREE.Mesh(new THREE.PlaneGeometry(760, 760), additive({ uTime: U.uTime, uHalo }, `uniform float uTime, uHalo; varying vec2 vUv;
  void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
    float c = exp(-r * 4.5) * 0.42 + pow(max(0.0, sin(a * 20.0 + uTime * 0.1)), 42.0) * exp(-r * 2.8) * 0.35;
    c *= smoothstep(1.0, 0.55, r);
    vec3 col = mix(vec3(1.0, 0.78, 0.38), vec3(0.28, 0.88, 0.68), smoothstep(0.15, 0.55, r));
    gl_FragColor = vec4(col * c * uHalo * 0.28, 1.0); }`));
haloBig.position.set(0, 134, -55); statue.add(haloBig);

// 2) 两侧竖排悬浮古篆招魂神文（致敬参考视频 ref_sheet_1 #7 #11 竖排金色青色古篆符文！）
const runeColsMesh = new THREE.Mesh(new THREE.PlaneGeometry(180, 150), additive({ uTime: U.uTime, uHalo }, `uniform float uTime, uHalo; varying vec2 vUv;
  float h1(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main(){
    vec2 p = vUv * 2.0 - 1.0;
    float ax = abs(p.x);
    // 左右各两列竖排古篆字格
    float colBand = smoothstep(0.055, 0.015, abs(ax - 0.58)) + smoothstep(0.045, 0.012, abs(ax - 0.76)) * 0.75;
    if(colBand < 0.01) discard;
    float colId = floor(ax * 10.0) + sign(p.x) * 3.0;
    float scrollY = p.y * 5.5 - uTime * 0.18 + colId * 0.7;
    float charCell = floor(scrollY);
    vec2 gUv = vec2(fract((ax - 0.53) * 14.0), fract(scrollY));
    // 篆书笔画栅格模拟
    vec2 sub = floor(gUv * vec2(5.0, 6.0));
    vec2 f = fract(gUv * vec2(5.0, 6.0));
    float stroke = step(0.46, h1(vec2(charCell + colId * 17.0, sub.x + sub.y * 5.0))) * step(0.16, f.x) * step(0.16, f.y);
    stroke *= step(0.18, gUv.y) * step(gUv.y, 0.84) * step(0.15, gUv.x) * step(gUv.x, 0.85);
    float fadeY = smoothstep(1.0, 0.45, abs(p.y));
    float flicker = 0.65 + 0.35 * sin(uTime * 2.6 + charCell * 1.9);
    vec3 c = mix(vec3(1.0, 0.82, 0.42), vec3(0.38, 0.96, 0.78), step(0.68, ax));
    gl_FragColor = vec4(c * stroke * colBand * fadeY * flicker * uHalo * 0.85, 1.0);
  }`));
runeColsMesh.position.set(0, 120, -10); statue.add(runeColsMesh);

// 通天神光柱（柔和清透，不遮挡神女容貌）
const pillarFS = amp => `uniform float uTime, uAmp; varying vec2 vUv; varying vec3 vWP; varying vec3 vN; ${NOISE}
  void main(){ vec3 V = normalize(cameraPosition - vWP); float core = pow(abs(dot(normalize(vN), V)), 1.7);
    float st = 0.6 + 0.4 * snoise(vec3(vUv.x * 14.0, vUv.y * 40.0 - uTime * 3.0, 0.0));
    float fade = pow(1.0 - vUv.y, 2.5) * smoothstep(0.0, 0.018, vUv.y);
    vec3 col = mix(vec3(0.32, 0.92, 0.72), vec3(1.0, 0.88, 0.62), core) * core * st * fade * uAmp * ${amp};
    gl_FragColor = vec4(col, 1.0); }`;
const pillar = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 4000, 32, 1, true), additive({ uTime: U.uTime, uAmp: uPillar }, pillarFS('0.58')));
pillar.position.set(0, 160 + 2000, -18); scene.add(pillar);
const pillar2 = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 4000, 32, 1, true), additive({ uTime: U.uTime, uAmp: uPillar }, pillarFS('0.22')));
pillar2.position.copy(pillar.position); scene.add(pillar2);

// 一次性光效池（金翠神波、球形灵罩、月牙剑气、苍穹引剑）
const fxList = [];
const ringFS = `uniform float uAmp; varying vec2 vUv;
  void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); if(r > 1.0) discard;
    float band = exp(-pow((r - 0.96) / 0.022, 2.0)); float tr = smoothstep(0.55, 0.96, r) * step(r, 0.96) * 0.24;
    vec3 col = mix(vec3(1.0, 0.78, 0.36), vec3(0.30, 0.95, 0.72), 0.38) * (band * 2.0 + tr) + vec3(1.0, 0.96, 0.86) * band * band * 1.2;
    gl_FragColor = vec4(col * uAmp, 1.0); }`;
function spawnAirRing(y, maxR, dur, amp = 1) {
  const u = { uAmp: { value: 0 } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(u, ringFS)); m.rotation.x = -Math.PI / 2; m.position.y = y; scene.add(m);
  fxList.push({ t0: time, dur, m, upd: k => { const s = easeOut(k) * maxR + 5; m.scale.set(s, s, 1); u.uAmp.value = amp * (1 - k) * Math.min(1, k * 12); } });
}
function spawnShell(maxR, dur, amp = 1) {
  const u = { uAmp: { value: 0 }, uTime: U.uTime };
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), additive(u, `uniform float uAmp, uTime; varying vec3 vWP; varying vec3 vN; ${NOISE}
    void main(){ vec3 V = normalize(cameraPosition - vWP); float f = pow(1.0 - abs(dot(normalize(vN), V)), 2.6); float n = snoise(vWP * 0.012 + uTime * 0.6) * 0.5 + 0.5;
      vec3 c = mix(vec3(1.0, 0.80, 0.38), vec3(0.28, 0.95, 0.72), n * 0.55);
      gl_FragColor = vec4(c * f * (0.45 + 0.85 * n) * uAmp * 1.5, 1.0); }`));
  m.position.set(0, 115, 0); scene.add(m);
  fxList.push({ t0: time, dur, m, upd: k => { const s = easeOut(k) * maxR + 10; m.scale.setScalar(s); u.uAmp.value = amp * (1 - k) * (1 - k) * Math.min(1, k * 10); } });
}
function spawnCrescent() {
  const u = { uAmp: { value: 0 } };
  const g = new THREE.Group(); g.rotation.z = -0.58; g.position.set(0, 102, 18); scene.add(g);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(u, `uniform float uAmp; varying vec2 vUv;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x) - 1.5708;
      float tp = smoothstep(1.25, 0.1, abs(a)); float w = 0.10 * tp + 0.004;
      float band = exp(-pow((r - 0.86) / w, 2.0)) * step(abs(a), 1.3); float core = exp(-pow((r - 0.88) / (w * 0.35), 2.0)) * step(abs(a), 1.3);
      vec3 col = vec3(0.25, 0.95, 0.72) * band * 1.5 * tp + vec3(1.0, 0.92, 0.68) * core * 2.2 * tp;
      gl_FragColor = vec4(col * uAmp, 1.0); }`));
  m.rotation.x = Math.PI / 2; g.add(m);
  fxList.push({ t0: time, dur: 1.6, m: g, upd: k => { const e = easeOut(k); const s = 38 + e * 290; m.scale.set(s, s, 1); g.position.z = 18 + e * 185; g.position.y = 102 + e * 65; u.uAmp.value = (1 - k) * (1 - k) * Math.min(1, k * 15) * 0.9; } });
}
const groundWaveList = [];
function spawnGroundWave(x, z, speed, amp, life) { groundWaveList.push({ x, z, t0: time, speed, amp, life }); if (groundWaveList.length > 8) groundWaveList.shift(); }
function spawnSkySword(target) {
  const start = target.clone().add(new V3((rand() - 0.5) * 240, 280 + rand() * 130, (rand() - 0.5) * 160));
  const dir = target.clone().sub(start).normalize();
  const u = { uAmp: { value: 1 } };
  const g = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 92), additive(u, `uniform float uAmp; varying vec2 vUv;
    void main(){ float x = 1.0 - abs(vUv.x * 2.0 - 1.0); float y = pow(vUv.y, 1.8) * smoothstep(1.0, 0.88, vUv.y);
      vec3 col = mix(vec3(0.22, 0.95, 0.68), vec3(1.0, 0.94, 0.75), x * vUv.y) * pow(x, 2.2) * y * 2.3;
      gl_FragColor = vec4(col * uAmp, 1.0); }`));
  const beam2 = beam.clone(); beam2.rotation.y = Math.PI / 2;
  g.add(beam, beam2);
  g.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir);
  scene.add(g);
  const ru = { uAmp: { value: 0 } };
  const burst = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(ru, ringFS));
  burst.position.copy(target); burst.lookAt(camera.position); scene.add(burst);
  fxList.push({ t0: time, dur: 1.15, m: g, upd: k => { const e = easeOut(Math.min(1, k * 1.35)); g.position.lerpVectors(start, target, e); u.uAmp.value = (1 - k) * Math.min(1, k * 10); } });
  fxList.push({ t0: time, dur: 1.4, m: burst, upd: k => { burst.lookAt(camera.position); const kk = clamp((k - 0.45) / 0.55, 0, 1); const s = 6 + easeOut(kk) * 90; burst.scale.set(s, s, 1); ru.uAmp.value = kk > 0 ? (1 - kk) * 1.05 : 0; } });
}

/* 翠玉神剑挥斩丝光拖尾 */
const TRAIL_N = 14;
const trailPos = new Float32Array(TRAIL_N * 2 * 3), trailA = new Float32Array(TRAIL_N * 2);
const trailHist = Array.from({ length: TRAIL_N }, () => [new V3(), new V3()]);
const trailGeo = new THREE.BufferGeometry();
{ const idx = []; for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  for (let i = 0; i < TRAIL_N; i++) { trailA[i * 2] = trailA[i * 2 + 1] = 1 - i / (TRAIL_N - 1); }
  const tb = new Float32Array(TRAIL_N * 2); for (let i = 0; i < TRAIL_N; i++) { tb[i * 2] = 0; tb[i * 2 + 1] = 1; }
  trailGeo.setAttribute('aB', new THREE.BufferAttribute(tb, 1));
  trailGeo.setIndex(idx); trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage)); trailGeo.setAttribute('aA', new THREE.BufferAttribute(trailA, 1)); }
const uTrail = { value: 0 };
const trail = new THREE.Mesh(trailGeo, additive({ uTrail }, `uniform float uTrail; varying float vA; varying float vB; void main(){ vec3 c = mix(vec3(0.22, 0.95, 0.68), vec3(1.0, 0.90, 0.62), vA * vB); float edge = pow(vB, 2.5); gl_FragColor = vec4(c * pow(vA, 2.2) * edge * uTrail * 0.92, 1.0); }`,
  `attribute float aA; attribute float aB; varying float vA; varying float vB; void main(){ vA = aA; vB = aB; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`));
trail.frustumCulled = false; scene.add(trail);
let trailInit = false;

/* =========================================================
   万千翠玉流金飞剑（挥出神剑散发无数小剑 -> 剑阵环绕 -> 万剑归宗收拢）
   ========================================================= */
const SWORD_N = Math.floor(1150 * Q);
const miniSwordGeo = (() => {
  const parts = [];
  const withColor = (g, fn) => { const pos = g.attributes.position, c = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { const v = fn(pos.getY(i)); c.set([v, v, v], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); if (!g.index) g.setIndex([...Array(pos.count).keys()]); return g; };
  const bl = lathe([[0.50, 0], [0.42, 5.6], [0.01, 7.8]], 4); bl.scale(1, 1, 0.28); parts.push(withColor(bl, () => 1));
  const gd = new THREE.BoxGeometry(1.85, 0.30, 0.42); parts.push(withColor(gd, () => 1));
  const gp = new THREE.CylinderGeometry(0.14, 0.14, 1.5, 5); gp.translate(0, -0.9, 0); parts.push(withColor(gp, () => 0.8));
  for (const rot of [0, Math.PI / 2]) {
    const t = new THREE.PlaneGeometry(0.76, 11, 1, 4); t.translate(0, -5.5, 0); t.rotateY(rot); parts.push(withColor(t, y => Math.pow(1 + y / 11, 2) * 0.09));
  }
  for (const p of parts) { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) p.deleteAttribute(k); }
  return mergeGeometries(parts);
})();
const miniSwordMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(0.65, 0.62, 0.50), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const swordsMesh = new THREE.InstancedMesh(miniSwordGeo, miniSwordMat, SWORD_N);
swordsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); swordsMesh.frustumCulled = false; scene.add(swordsMesh);
const SW = [];
{
  // 翠玉飞剑与鎏金飞剑交织
  const cJade = new THREE.Color(0.32, 0.98, 0.74), cGold = new THREE.Color(1.0, 0.82, 0.44), c = new THREE.Color();
  for (let i = 0; i < SWORD_N; i++) {
    const r0 = rand(); const d = { type: r0 < 0.62 ? 0 : r0 < 0.86 ? 1 : 2, a0: rand() * TAU, ph: rand() * TAU, bf: 0.25 + rand() * 0.75 };
    if (d.type === 0) { d.r = 72 + 375 * Math.sqrt(rand()); d.h = 100 + (d.r - 72) * 0.22 + rand() * 45; d.w = 0.5 * Math.sqrt(150 / d.r); }
    else if (d.type === 1) { const L = Math.floor(rand() * 3); d.r = 96 + L * 25 + rand() * 8; d.w = 0.34 * (L % 2 ? -1 : 1); d.dz = -36 - L * 6; }
    else { d.r = 28 + rand() * 40; d.h = 185 + rand() * 250; d.w = 0.9 + rand() * 0.5; }
    d.delayL = rand() * 2.0; d.delayG = (d.type === 0 ? (d.r / 450) * 0.7 : rand() * 0.7) + rand() * 0.5;
    d.bd = new V3(rand() - 0.5, rand() * 0.8 + 0.1, rand() - 0.2).normalize(); d.bD = 60 + rand() * 145;
    d.E = new V3(); d.C = new V3(); d.emitted = false; d.prev = new V3(); d.q = new THREE.Quaternion(); d.vis = false;
    d.s = 1.28 + rand() * 0.88;
    SW.push(d);
    c.copy(cJade).lerp(cGold, rand() < 0.58 ? rand() * 0.35 : 0.65 + rand() * 0.35);
    d.col = c.clone(); swordsMesh.setColorAt(i, c);
    swordsMesh.setMatrixAt(i, ZERO_M);
  }
}

/* =========================================================
   时间线与神女空灵配音联动
   ========================================================= */
const TL = { end: 28.0, launch: 10.35, gather: 15.6, restoreS: 21.2, restoreE: 26.5 };
let time = 0, seqActive = false, seqT = -1, evIdx = 0;
const shakes = [];
const shake = (amp, dur, sustain = false) => shakes.push({ t0: time, amp, dur, sustain });
const sfx = makeSfx();
const EVENTS = [
  [0.0,   () => { shake(0.55, 2.6, true); sfx.rumble(2.8); sfx.crack(); sfx.voice('v1'); }], // “魂兮归来……返故庭……”
  [1.2,   () => sfx.crack()],
  [2.4,   () => { shake(2.1, 1.8); sfx.boom(0.85); spawnGroundWave(0, 0, 140, 0.7, 2.5); spawnAirRing(32, 165, 2.0, 0.65); }],
  [4.5,   () => { sfx.chime(); sfx.voice('v2'); }],                                        // “魂兮归来……与吾征戍……”
  [5.8,   () => sfx.whoosh(2.0, 200, 1100)],
  [6.6,   () => { shake(1.1, 1.3); sfx.boom(0.55); spawnGroundWave(0, 0, 230, 1.4, 3.5); spawnAirRing(115, 520, 2.6); spawnShell(600, 2.8); }],
  [7.4,   () => { shake(0.85, 1.1); sfx.boom(0.38); spawnGroundWave(0, 0, 230, 1.15, 3.5); spawnAirRing(148, 600, 2.8, 0.8); }],
  [8.2,   () => { shake(0.75, 1.1); sfx.boom(0.32); spawnGroundWave(0, 0, 230, 0.95, 3.5); spawnAirRing(72, 480, 2.6, 0.7); spawnShell(700, 3.0, 0.68); }],
  [9.2,   () => { sfx.whoosh(0.9, 300, 2400); sfx.voice('v3'); }],                         // “神剑既出，荡尽妖氛！”
  [10.15, () => sfx.slash()],
  [10.35, () => { shake(1.6, 1.0); spawnCrescent(); sfx.shimmer(); }],
  [11.2,  () => sfx.shimmer()],
  [15.4,  () => { sfx.whoosh(2.3, 2800, 300); sfx.voice('v4'); }],                         // “万剑归宗，护佑一方！”
  [17.9,  () => { shake(2.4, 1.7); sfx.boom(0.95); sfx.chime(); spawnGroundWave(0, 0, 260, 1.9, 3.5); spawnAirRing(172, 700, 2.8, 0.95); spawnShell(780, 3.0, 0.55); }],
  [21.2,  () => { sfx.rumble(4.5); shake(0.32, 4.5, true); sfx.voice('v5'); }],            // “神躯化石……永镇山河……”
  [26.2,  () => sfx.chime(0.5)],
];

function startSequence() {
  if (seqActive) return false;
  seqActive = true; seqT = 0; evIdx = 0; trailInit = false;
  for (const s of shards) s.rel = false;
  for (const d of SW) { d.emitted = false; d.vis = false; }
  return true;
}

const tmpV = new V3(), tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4(), tmpS = new V3(), tmpC = new THREE.Color();
const bladeBaseW = new V3(), bladeTipW = new V3();
const UPY = new V3(0, 1, 0);

function floorAt(x, z) { const r = Math.hypot(x, z); return r < 20 ? 28 : r < 36 ? 15 : r < 48 ? 10 : r < 58 ? 5 : 0; }
function updateShards(st) {
  const active = st >= SHAT_S - 0.1;
  const thr = U.uReveal.value * 1.24 - 0.12;
  const restoring = st >= TL.restoreS;
  let anyVis = false;
  for (let i = 0; i < SHARD_N; i++) {
    const s = shards[i];
    if (!active) { if (s.rel) s.rel = false; shardMesh.setMatrixAt(i, ZERO_M); continue; }
    if (!s.rel && !restoring && thr > s.g) { s.rel = true; s.rt = DEBUG_T !== null ? SHAT_S + s.g * (SHAT_E - SHAT_S) : st; }
    if (!s.rel) { shardMesh.setMatrixAt(i, ZERO_M); continue; }
    const age = st - s.rt;
    const e1 = 1 - Math.exp(-1.6 * age);
    let x = s.o.x + s.d.x * s.D * e1, y = s.o.y + s.d.y * s.D * e1, z = s.o.z + s.d.z * s.D * e1;
    if (s.fall) { y -= 9 * age * age; const fl = floorAt(x, z) + s.sc.y * 0.5; if (y < fl) y = fl; }
    else { y += Math.sin(age * 0.7 + s.ph) * 4 * Math.min(age, 1) + age * 0.8; const ang = s.w * age * e1; const c = Math.cos(ang), sn = Math.sin(ang); const nx = x * c - z * sn; z = x * sn + z * c; x = nx; }
    let k = 0;
    if (restoring) k = ss(Math.min(s.g + 0.3, 1.12), s.g, thr);
    if (k >= 0.999) { shardMesh.setMatrixAt(i, ZERO_M); continue; }
    const e = easeIO(k);
    tmpV.set(x, y, z).lerp(s.o, e);
    const spinA = (s.fall && y <= floorAt(x, z) + s.sc.y * 0.5 + 0.01) ? Math.min(age, 1.2) * s.spin : age * s.spin;
    tmpQ.setFromAxisAngle(s.axis, spinA * (1 - e)).multiply(s.q);
    tmpS.copy(s.sc).multiplyScalar(1 - 0.25 * e);
    tmpM.compose(tmpV, tmpQ, tmpS); shardMesh.setMatrixAt(i, tmpM); anyVis = true;
  }
  shardMesh.instanceMatrix.needsUpdate = true;
  shardMat.emissiveIntensity = active ? 0.85 * Math.exp(-Math.max(0, st - SHAT_S) * 0.8) + 0.22 * ss(TL.restoreS, TL.restoreS + 1, st) : 0;
  shardMesh.visible = anyVis;
}

const F = new V3(), P = new V3(), C2 = new V3(), T = new V3();
function formation(d, s, out) {
  const ang = d.a0 + d.w * s;
  if (d.type === 0) out.set(Math.cos(ang) * d.r, d.h + Math.sin(ang * 2 + d.ph) * 6, Math.sin(ang) * d.r);
  else if (d.type === 1) out.set(Math.cos(ang) * d.r, 134 + Math.sin(ang) * d.r, d.dz);
  else out.set(Math.cos(ang) * d.r, d.h + s * 14, Math.sin(ang) * d.r);
  return out;
}
const bez = (a, b, c, u, out) => out.set(
  (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * b.x + u * u * c.x,
  (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * b.y + u * u * c.y,
  (1 - u) * (1 - u) * a.z + 2 * (1 - u) * u * b.z + u * u * c.z);
function updateSwords(st) {
  const s = st - TL.launch;
  let any = false;
  for (let i = 0; i < SWORD_N; i++) {
    const d = SW[i];
    const G0 = TL.gather - TL.launch + d.delayG;
    if (st < 0 || s < d.delayL || s > G0 + 1.3) { if (d.vis) { swordsMesh.setMatrixAt(i, ZERO_M); d.vis = false; } continue; }
    formation(d, s, F);
    let fade = Math.min(1, (s - d.delayL) / 0.9);
    if (s < d.delayL + 1.7) {
      if (!d.emitted) { d.E.lerpVectors(bladeBaseW, bladeTipW, d.bf); d.C.copy(d.E).addScaledVector(d.bd, d.bD); d.prev.copy(d.E); d.emitted = true; d.q.setFromUnitVectors(UPY, d.bd); }
      bez(d.E, d.C, F, easeOut((s - d.delayL) / 1.7), P);
    } else if (s < G0) P.copy(F);
    else {
      const u = easeIn(clamp((s - G0) / 1.3, 0, 1));
      T.lerpVectors(bladeBaseW, bladeTipW, d.bf);
      C2.copy(F).lerp(T, 0.5).addScaledVector(d.bd, 90);
      bez(F, C2, T, u, P);
      fade *= 1 - 0.7 * u;
    }
    tmpV.subVectors(P, d.prev);
    if (tmpV.lengthSq() > 1e-6) { tmpQ.setFromUnitVectors(UPY, tmpV.normalize()); d.q.slerp(tmpQ, 0.35); }
    d.prev.copy(P);
    const sc = d.s * Math.min(1, (s - d.delayL) * 4);
    tmpS.set(sc, sc, sc); tmpM.compose(P, d.q, tmpS); swordsMesh.setMatrixAt(i, tmpM); d.vis = true; any = true;
    swordsMesh.setColorAt(i, tmpC.copy(d.col).multiplyScalar(fade * fade));
  }
  swordsMesh.instanceMatrix.needsUpdate = true;
  if (swordsMesh.instanceColor) swordsMesh.instanceColor.needsUpdate = true;
  swordsMesh.visible = any;
}

function updateTrail() {
  if (!trailInit) { for (const h of trailHist) { h[0].copy(bladeBaseW); h[1].copy(bladeTipW); } trailInit = true; }
  const last = trailHist.pop(); last[0].copy(bladeBaseW); last[1].copy(bladeTipW); trailHist.unshift(last);
  for (let i = 0; i < TRAIL_N; i++) { const [a, b] = trailHist[i]; trailPos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6); }
  trailGeo.attributes.position.needsUpdate = true;
}

function applyTimeline(st) {
  const on = st >= 0;
  const crack = on ? ss(0, 2.6, st) * (1 - ss(TL.restoreE - 1.0, TL.restoreE + 1.2, st)) : 0;
  let reveal = 0;
  if (on) reveal = st < TL.restoreS ? lin(SHAT_S, SHAT_E, st) : 1 - lin(TL.restoreS, TL.restoreE - 0.4, st);
  const divine = on ? ss(3.5, 6.0, st) * (1 - ss(20.8, TL.restoreE, st)) : 0;
  const flash = on ? (st > 17.9 ? 1.1 * Math.exp(-(st - 17.9) * 2.5) : 0) + (st > SHAT_S ? 0.42 * Math.exp(-(st - SHAT_S) * 3) : 0) + (st > 10.35 ? 0.22 * Math.exp(-(st - 10.35) * 4) : 0) : 0;
  U.uCrack.value = crack; U.uReveal.value = reveal; U.uDivine.value = divine; U.uFlash.value = flash;
  uHalo.value = on ? ss(4.5, 6.8, st) * (1 - ss(19.2, 21.8, st)) : 0;
  uPillar.value = on ? ss(5.8, 6.8, st) * (1 - ss(18.5, 20.5, st)) : 0;
  uTrail.value = on ? ss(8.5, 9.0, st) * (1 - ss(19.5, 20.5, st)) : 0;
  uOrbGlow.value = divine;
  applyPose(poseAt(st));
  // 左手随唤醒微微托举灵珠
  armL.shoulder.rotation.x = -0.55 - 0.18 * divine;
  spiritOrb.position.y = -4.6 + 0.55 * Math.sin(time * 2.2) * divine;
  orbHalo.lookAt(camera.position);

  head.rotation.x = 0.06 - 0.22 * (on ? ss(10.9, 12.0, st) * (1 - ss(18.4, 20.2, st)) : 0);
  head.rotation.y = Math.sin(time * 0.45) * 0.05 * divine;
  godLight.intensity = divine * 0.22 + flash * 0.55;
  miniLotusMat.color.setRGB(1.0 + 0.45 * divine, 0.76 + 0.35 * divine, 0.32 + 0.18 * divine);
  scene.fog.color.copy(FOG_BASE).lerp(FOG_DIVINE, divine * 0.6);
  U.uFogCol.value.set(scene.fog.color.r, scene.fog.color.g, scene.fog.color.b);
  bloom.strength = 0.34 + 0.08 * divine + 0.28 * flash;
  renderer.toneMappingExposure = 0.94 + 0.18 * flash;
}

/* =========================================================
   后期泛光
   ========================================================= */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.38, 0.90);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* =========================================================
   纯视觉交互（无任何文字与按钮）
   ========================================================= */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tapEl = document.getElementById('tap');
let tapT = -10, lastInteract = -100;
function showTap(x, y) { tapEl.style.left = x + 'px'; tapEl.style.top = y + 'px'; tapT = time; }
function updateTap() {
  const k = (time - tapT) / 0.85;
  if (k < 0 || k > 1) { tapEl.style.opacity = 0; return; }
  tapEl.style.opacity = ((1 - k) * Math.min(1, k * 8)).toFixed(3);
  tapEl.style.transform = `scale(${0.4 + easeOut(k) * 1.0})`;
}
function handleClick(cx, cy) {
  sfx.init();
  showTap(cx, cy);
  ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(statueMeshes, false)[0];
  if (hit) {
    if (!startSequence()) { spawnAirRing(hit.point.y, 120, 1.4, 0.8); sfx.chime(0.35); }
    return 'statue';
  }
  const g = raycaster.intersectObject(ground, false)[0];
  if (g) { spawnGroundWave(g.point.x, g.point.z, 72, 1.15, 2.6); sfx.ping(); return 'ground'; }
  const fl = raycaster.intersectObjects(floaters, false)[0];
  if (fl) { spawnSkySword(fl.point); spawnAirRing(fl.object.position.y, 95, 1.5, 0.75); sfx.chime(0.4); return 'floater'; }
  const skyPt = new V3(); raycaster.ray.at(520, skyPt);
  if (skyPt.y < 30) skyPt.y = 60;
  spawnSkySword(skyPt); sfx.ping(); sfx.slash();
  return 'sky';
}
let downX = 0, downY = 0, downT = 0;
renderer.domElement.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY; downT = performance.now(); lastInteract = time; sfx.init(); });
renderer.domElement.addEventListener('pointerup', e => {
  lastInteract = time;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) < 8 && performance.now() - downT < 500) handleClick(e.clientX, e.clientY);
});
let hoverTarget = 0, hoverPending = false;
renderer.domElement.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || hoverPending) return; hoverPending = true;
  requestAnimationFrame(() => {
    hoverPending = false;
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(statueMeshes, false).length > 0;
    hoverTarget = hit && !seqActive ? 1 : 0; renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
  });
});
renderer.domElement.addEventListener('wheel', () => { lastInteract = time; }, { passive: true });

function onResize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h; camera.fov = w / h < 0.8 ? 64 : 50; camera.updateProjectionMatrix();
  renderer.setSize(w, h); composer.setSize(w, h);
  PR.value = renderer.getPixelRatio() * h / 900;
}
addEventListener('resize', onResize);

/* =========================================================
   声音系统：神女古韵配音（audio/v1..v5.mp3）+ 古琴钟磬神音合成
   ========================================================= */
function makeSfx() {
  const S = { ctx: null, on: true, voices: {}, rawVoices: {} };
  // 预先静默拉取配音文件字节，首次点击解锁 AudioContext 后立即解码播放零延迟
  if (!CAPTURE) {
    for (const k of ['v1', 'v2', 'v3', 'v4', 'v5']) {
      fetch(`./audio/${k}.mp3`).then(r => r.arrayBuffer()).then(b => {
        S.rawVoices[k] = b;
        if (S.ctx) S.ctx.decodeAudioData(b.slice(0)).then(ab => { S.voices[k] = ab; }).catch(() => {});
      }).catch(() => {});
    }
  }
  S.init = () => {
    if (CAPTURE) return;
    if (S.ctx) { if (S.ctx.state === 'suspended') S.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = S.ctx = new AC();
    S.master = c.createGain(); S.master.gain.value = 0.78; S.master.connect(c.destination);
    for (const [k, b] of Object.entries(S.rawVoices)) {
      if (!S.voices[k]) c.decodeAudioData(b.slice(0)).then(ab => { S.voices[k] = ab; }).catch(() => {});
    }
    const len = c.sampleRate * 2, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; S.noise = b;
    // 幽远神国祭祀低吟环境声场
    const pad = c.createGain(); pad.gain.value = 0.042; pad.connect(S.master);
    for (const f of [65.41, 98.0, 146.83, 196.0]) {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const lfo = c.createOscillator(); lfo.frequency.value = 0.07 + f * 0.0004;
      const lg = c.createGain(); lg.gain.value = 0.35; lfo.connect(lg);
      const g = c.createGain(); g.gain.value = f > 150 ? 0.25 : 0.45; lg.connect(g.gain);
      o.connect(g).connect(pad); o.start(); lfo.start();
    }
  };
  const ok = () => S.ctx && S.on;
  S.voice = name => {
    if (!ok()) return;
    const play = ab => { const src = S.ctx.createBufferSource(); src.buffer = ab; const g = S.ctx.createGain(); g.gain.value = 0.95; src.connect(g).connect(S.master); src.start(); };
    if (S.voices[name]) play(S.voices[name]);
    else if (S.rawVoices[name]) S.ctx.decodeAudioData(S.rawVoices[name].slice(0)).then(ab => { S.voices[name] = ab; play(ab); }).catch(() => {});
  };
  const nz = (dur, freq, q, gain, type = 'lowpass', attack = 0.01, delay = 0) => {
    if (!ok()) return null; const c = S.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = S.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(S.master); s.start(t); s.stop(t + dur + 0.1); return { f, t };
  };
  const tone = (freq, dur, gain, type = 'sine', attack = 0.02, delay = 0, slide = null) => {
    if (!ok()) return; const c = S.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(S.master); o.start(t); o.stop(t + dur + 0.1);
  };
  S.rumble = (d = 3) => { nz(d, 88, 1, 0.72, 'lowpass', d * 0.35); tone(42, d, 0.26, 'sine', d * 0.3); };
  S.boom = (k = 1) => { nz(2.5, 175, 0.7, 0.9 * k, 'lowpass', 0.006); tone(60, 2.2, 0.58 * k, 'sine', 0.006, 0, 28); };
  S.crack = () => { for (let i = 0; i < 7; i++) nz(0.14, 1700 + Math.random() * 2500, 2, 0.28, 'bandpass', 0.002, i * 0.13 + Math.random() * 0.08); };
  // 五声宫商角徵羽古琴泛音与编钟清响
  S.chime = (k = 1) => { [587.33, 659.25, 783.99, 987.77, 1174.66].forEach((f, i) => tone(f, 4.6, 0.08 * k, 'sine', 0.03, i * 0.11)); };
  S.whoosh = (dur = 1.2, f0 = 400, f1 = 3000) => { const r = nz(dur, f0, 1.4, 0.42, 'bandpass', dur * 0.5); if (r) r.f.frequency.exponentialRampToValueAtTime(f1, r.t + dur); };
  S.slash = () => { nz(0.5, 5800, 0.8, 0.55, 'highpass', 0.01); tone(1750, 0.55, 0.05, 'triangle', 0.005, 0, 580); };
  S.shimmer = () => { for (let i = 0; i < 16; i++) tone(1350 + Math.random() * 2600, 1.4, 0.022, 'sine', 0.01, Math.random() * 1.3); };
  S.ping = () => { tone(783.99, 1.8, 0.06, 'sine', 0.008); tone(1174.66, 1.4, 0.03, 'sine', 0.01, 0.06); };
  return S;
}

/* =========================================================
   主循环与启动
   ========================================================= */
let hoverV = 0;
const camSaved = new V3();
function step(dt) {
  time += dt; U.uTime.value = time;
  if (seqActive) { seqT += dt; if (seqT > TL.end) { seqActive = false; seqT = -1; } }
  let st = seqActive ? seqT : -1;
  if (DEBUG_T !== null) st = DEBUG_T;
  if (seqActive) while (evIdx < EVENTS.length && EVENTS[evIdx][0] <= seqT) EVENTS[evIdx++][1]();
  applyTimeline(st);
  if (DEBUG_POSE) applyPose(POSES[DEBUG_POSE]);
  hoverV += (hoverTarget - hoverV) * Math.min(1, dt * 6); U.uHover.value = hoverV;

  statue.updateMatrixWorld(true);
  sword.localToWorld(bladeBaseW.copy(BLADE_BASE)); sword.localToWorld(bladeTipW.copy(BLADE_TIP));
  updateShards(st); updateSwords(st); updateTrail();
  if (params.has('noswords') || params.has('clean')) swordsMesh.visible = false;
  if (params.has('clean')) shardMesh.visible = false;
  dustU.uDustT.value = st >= SHAT_S && st < TL.restoreS ? st - SHAT_S : -1;

  for (let i = fxList.length - 1; i >= 0; i--) { const f = fxList[i]; const k = (time - f.t0) / f.dur; if (k >= 1) { scene.remove(f.m); f.m.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); fxList.splice(i, 1); } else f.upd(Math.max(0, k)); }
  for (let i = 0; i < 8; i++) {
    const w = groundWaveList[i];
    if (!w) { groundWaves[i].set(0, 0, 0, 0); continue; }
    const age = time - w.t0; const k = age / w.life;
    groundWaves[i].set(w.x, w.z, age * w.speed, k < 1 ? w.amp * (1 - k) * Math.min(1, age * 10) : 0);
  }
  for (let i = groundWaveList.length - 1; i >= 0; i--) if (time - groundWaveList[i].t0 > groundWaveList[i].life) groundWaveList.splice(i, 1);
  for (const f of floaters) f.position.y = f.userData.y0 + Math.sin(time * f.userData.sp + f.userData.ph) * 6;
  updateTap();

  if (!CAPTURE) {
    controls.autoRotate = time - lastInteract > 6;
    controls.update(dt);
    if (camera.position.y < 2.5) camera.position.y = 2.5;
  }
  let sAmp = 0;
  for (let i = shakes.length - 1; i >= 0; i--) { const s = shakes[i]; const a = time - s.t0; if (a > s.dur) { shakes.splice(i, 1); continue; } sAmp += s.sustain ? s.amp * Math.sin(Math.PI * a / s.dur) : s.amp * Math.exp(-a * 3 / s.dur * 1.5); }
  camSaved.copy(camera.position);
  if (sAmp > 0) camera.position.add(tmpV.set(Math.sin(time * 61) + Math.sin(time * 37), Math.sin(time * 53 + 1) + Math.sin(time * 29), Math.sin(time * 47 + 2)).multiplyScalar(sAmp * 0.45));
  composer.render(dt);
  camera.position.copy(camSaved);
}

let firstFrame = true;
function hideVeil() { if (!firstFrame) return; firstFrame = false; const v = document.getElementById('veil'); if (v) { v.style.opacity = 0; setTimeout(() => v.remove(), 1400); } }
if (CAPTURE) {
  window.__setCam = (px, py, pz, tx, ty, tz) => { camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz); };
  window.__advance = dt => { step(dt); };
  window.__tapWorld = (x, y, z) => { const v = new V3(x, y, z).project(camera); const cx = (v.x + 1) / 2 * innerWidth, cy = (1 - v.y) / 2 * innerHeight; return handleClick(cx, cy); };
  window.__tapScreen = (u, v) => handleClick(u * innerWidth, v * innerHeight);
  window.__hover = v => { hoverTarget = v; };
  window.__start = () => startSequence();
  step(0.016); hideVeil(); document.getElementById('veil')?.remove();
  window.__ready = true;
} else {
  let prev = performance.now();
  renderer.setAnimationLoop(now => { const dt = Math.min((now - prev) / 1000, 0.05); prev = now; step(dt); hideVeil(); });
}
