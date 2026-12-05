import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* =====================================================================
   莲华元君 · 3D 立体版
   神女：深度估计浮雕（前后双壳，可 360° 环绕）
   场景：真 3D 大地 / 废墟 / 浮岛 / 金莲台 / 云海 / 天穹
   ===================================================================== */
const V = 'v=4';
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const DEBUG_T = params.has('t') ? parseFloat(params.get('t')) : null;
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const Q = isMobile ? 0.55 : 1;

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lin = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
const ss = (a, b, x) => { const t = lin(a, b, x); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
let seed = 90210;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const V3 = THREE.Vector3;

/* ---------------- 渲染器 ---------------- */
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 1, 9000);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth * (isMobile ? 0.5 : 1), innerHeight * (isMobile ? 0.5 : 1)), 0.4, 0.5, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const NOISE = /* glsl */`
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n)); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=0.5; } return s; }
float vedge(vec2 p){ vec2 i=floor(p),f=fract(p); float d1=8.0,d2=8.0;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=h22(i+g); vec2 r=g+o-f; float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;} }
  return sqrt(d2)-sqrt(d1); }
vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0,4,2),6.0)-3.0)-1.0,0.0,1.0); }
`;

/* ---------------- 资源 ---------------- */
const loader = new THREE.TextureLoader();
const loadTex = (u, srgb = true) => new Promise((res, rej) => loader.load(`${u}?${V}`, t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, rej));
const loadImg = u => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `${u}?${V}`; });
const meta = await (await fetch(`tex/meta.json?${V}`)).json();
const [tSky, tGod, tStone, tBack, tBackStone, tDep, tBackDep, tGround, tRock, imgGod, imgDep, imgSky] = await Promise.all([
  loadTex('tex/sky.webp'), loadTex('tex/goddess.webp'), loadTex('tex/goddess_stone.webp'),
  loadTex('tex/goddess_back.webp'), loadTex('tex/goddess_back_stone.webp'),
  loadTex('tex/goddess_depth.png', false), loadTex('tex/goddess_back_depth.png', false),
  loadTex('tex/ground_tile.webp'), loadTex('tex/rock_tile.webp'),
  loadImg('tex/goddess.webp'), loadImg('tex/goddess_depth.png'), loadImg('tex/sky.webp'),
]);
function sampler(img, w) {
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * img.height / img.width);
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  return (u, v, ch = 3) => { const px = clamp(Math.floor(u * c.width), 0, c.width - 1), py = clamp(Math.floor(v * c.height), 0, c.height - 1); return d[(py * c.width + px) * 4 + ch] / 255; };
}
const alphaAt = sampler(imgGod, 200);
const depthAt = sampler(imgDep, 192);
const skyAt = sampler(imgSky, 64);
// 地平雾色：取天空图底部平均色
const fogCol = new THREE.Color();
{ let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < 64; i++) for (const v of [0.9, 0.95, 0.99]) { r += skyAt(i / 64, v, 0); g += skyAt(i / 64, v, 1); b += skyAt(i / 64, v, 2); n++; }
  fogCol.setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace).multiplyScalar(0.5); }
const skyTop = new THREE.Color(); { let r = 0, g = 0, b = 0; for (let i = 0; i < 64; i++) { r += skyAt(i / 64, 0.01, 0); g += skyAt(i / 64, 0.01, 1); b += skyAt(i / 64, 0.01, 2); } skyTop.setRGB(r / 64, g / 64, b / 64, THREE.SRGBColorSpace); }
scene.fog = new THREE.FogExp2(fogCol, 0.00022);
scene.background = fogCol;

/* ---------------- 全局 uniforms ---------------- */
const GM = meta.goddess;
const gAspect = GM.w / GM.h;
const GH = 200, GW = GH * gAspect;
const G_BOT = 21;                        // 画面底边（雾化衣摆）所在高度
const gCY = G_BOT + GH / 2;
const TH_F = GW * 0.2, TH_B = GW * 0.16; // 前/后浮雕厚度
const ORB = GM.orb || [0.522, 0.281];
const STAFF = Array.isArray(GM.staff && GM.staff[0]) ? GM.staff : [[0.257, 0.548], [0.236, 0.965]];
const uvW = (u, v, side = 1) => {
  const d = depthAt(u, v, 0);
  return new V3((u - 0.5) * GW * side, gCY + (0.5 - v) * GH, side * d * (side > 0 ? TH_F : TH_B));
};
const orbW = uvW(ORB[0], ORB[1]); orbW.z += 5;

const S = {
  uTime: { value: 0 }, uReveal: { value: 0 }, uCrack: { value: 0 }, uGlow: { value: 0 }, uHover: { value: 0 },
  uWind: { value: 0 }, uFlash: { value: 0 }, uAspect: { value: gAspect },
};

/* ---------------- 天穹 ---------------- */
const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), new THREE.ShaderMaterial({
  uniforms: { map: { value: tSky }, uTop: { value: skyTop }, uFog: { value: fogCol }, uGold: S.uGlow, uFlash: S.uFlash },
  vertexShader: `varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z=gl_Position.w; }`,
  fragmentShader: /* glsl */`uniform sampler2D map; uniform vec3 uTop,uFog; uniform float uGold,uFlash; varying vec3 vDir;
    void main(){ vec3 d=normalize(vDir); float a=atan(d.x,-d.z); float e=asin(clamp(d.y,-1.0,1.0));
      float u=0.5+a/3.14159265; u=1.0-abs(mod(u,2.0)-1.0);        // 镜像环绕，无缝
      float v=(e+0.035)/0.78;
      vec3 c=texture2D(map,vec2(u,1.0-clamp(v,0.001,0.999))).rgb;
      c=mix(c,uTop,smoothstep(0.92,1.35,v));
      c=mix(uFog,c,smoothstep(-0.02,0.06,v));
      c*=0.95+uGold*0.12+uFlash*0.35;
      gl_FragColor=vec4(c,1.0); }`,
  side: THREE.BackSide, depthWrite: false, fog: false,
}));
sky.renderOrder = -10;
tSky.wrapS = THREE.ClampToEdgeWrapping;
scene.add(sky);

/* ---------------- 灯光 ---------------- */
const hemi = new THREE.HemisphereLight(0x9aa0aa, 0x2a2420, 1.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd8a0, 2.2); sun.position.set(-150, 500, -900); scene.add(sun);
const fill = new THREE.DirectionalLight(0x8a96aa, 0.5); fill.position.set(300, 200, 700); scene.add(fill);
const divine = new THREE.PointLight(0x7dffb0, 0, 900, 1.2); divine.position.copy(orbW); scene.add(divine);

/* ---------------- 大地 ---------------- */
for (const t of [tGround, tRock]) { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; }
const groundMat = new THREE.MeshStandardMaterial({ map: tGround, roughness: 0.95, metalness: 0, emissiveMap: tGround, emissive: new THREE.Color(0.55, 0.32, 0.1), emissiveIntensity: 0.25 });
tGround.repeat.set(36, 36);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(10000, 10000), groundMat);
ground.rotation.x = -Math.PI / 2; scene.add(ground);

/* ---------------- 程序化岩石 / 废墟 ---------------- */
function hash3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  let r = 0;
  for (let k = 0; k < 8; k++) { const a = k & 1, b = (k >> 1) & 1, c = k >> 2; r += hash3(ix + a, iy + b, iz + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w); }
  return r;
}
const fbm3 = (x, y, z) => noise3(x, y, z) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1) * 0.28 + noise3(x * 4.3, y * 4.3, z * 4.3) * 0.17;
function rockGeo(detail = 3, amp = 0.35, sx = 1, sy = 1, sz = 1, s0 = 0) {
  const g = new THREE.IcosahedronGeometry(1, detail); const p = g.attributes.position; const v = new V3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm3(v.x * 1.7 + s0, v.y * 1.7 + s0 * 2, v.z * 1.7 - s0);
    v.multiplyScalar(1 + (n - 0.5) * amp * 2);
    v.set(v.x * sx, v.y * sy, v.z * sz);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}
const rockMat = new THREE.MeshStandardMaterial({ map: tRock, color: 0x9a9088, roughness: 0.92, metalness: 0.02, flatShading: true });
const darkRock = new THREE.MeshStandardMaterial({ map: tRock, color: 0x5c5650, roughness: 1, flatShading: true });
const env = new THREE.Group(); scene.add(env);
const addM = (g, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); env.add(o); return o; };

// 近处碎岩
for (let i = 0; i < 70 * Q + 20; i++) {
  const a = rand() * TAU, r = rand() < 0.5 ? 110 + rand() * 90 : 600 + rand() * 600, s = r < 300 ? 3 + rand() * 7 : 8 + rand() * rand() * 50;
  addM(rockGeo(2, 0.4, s * (0.8 + rand()), s * (0.4 + rand() * 0.7), s * (0.8 + rand()), i), rockMat, Math.sin(a) * r, s * 0.15, Math.cos(a) * r, 0, rand() * TAU);
}
// 两侧嶙峋山脊（参考图左右暗色岩坡）
for (let i = 0; i < 26; i++) {
  const a = rand() * TAU, r = 900 + rand() * 700, s = 70 + rand() * 140;
  addM(rockGeo(3, 0.45, s * 1.6, s * (0.7 + rand() * 0.9), s * 1.4, i * 3.3), darkRock, Math.sin(a) * r, s * 0.2, Math.cos(a) * r, 0, rand() * TAU);
}
// 远方群峰
for (let i = 0; i < 34; i++) {
  const a = (i / 34) * TAU + rand() * 0.15, r = 2300 + rand() * 900, h = 180 + rand() * 520;
  addM(rockGeo(2, 0.5, h * 0.9, h, h * 0.8, i * 7.1), darkRock, Math.sin(a) * r, h * 0.3, Math.cos(a) * r, 0, rand() * TAU);
}
// 倾斜古塔
function tower(x, z, h, r, lean, dir) {
  const g = new THREE.Group();
  const cyl = new THREE.CylinderGeometry(r * 0.88, r, h, 14, 10, false);
  const p = cyl.attributes.position;
  for (let i = 0; i < p.count; i++) { // 残破塔顶
    const y = p.getY(i);
    if (y > h / 2 - 1) p.setY(i, y - rand() * h * 0.12);
    const k = 1 + (fbm3(p.getX(i) * 0.1, y * 0.05, p.getZ(i) * 0.1) - 0.5) * 0.18;
    p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
  }
  cyl.computeVertexNormals();
  tRock.repeat.set(1, 1);
  const m = new THREE.Mesh(cyl, rockMat); m.position.y = h / 2; g.add(m);
  for (let k = 1; k < 6; k++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(r * (0.98 - k * 0.018) , r * 0.07, 6, 18), darkRock); ring.rotation.x = Math.PI / 2; ring.position.y = h * k / 6.5; g.add(ring); }
  for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(r * 0.35, r * 0.6, r * 0.2), darkRock); const a = rand() * TAU; b.position.set(Math.sin(a) * r * 0.95, h * (0.25 + rand() * 0.6), Math.cos(a) * r * 0.95); b.lookAt(0, b.position.y, 0); g.add(b); }
  g.position.set(x, 0, z); g.rotation.set(Math.cos(dir) * lean, 0, Math.sin(dir) * lean);
  env.add(g); return g;
}
tower(620, -560, 330, 26, 0.16, 1.1);
tower(-640, -300, 190, 15, 0.05, 0.3);
tower(760, 380, 260, 22, 0.12, -2.2);
tower(-760, 520, 300, 24, 0.1, 2.6);
tower(-180, -880, 230, 18, 0.08, 0.8);
for (let i = 0; i < 26; i++) { // 断柱
  const a = rand() * TAU, r = rand() < 0.4 ? 120 + rand() * 80 : 620 + rand() * 500, h = r < 300 ? 14 + rand() * 30 : 30 + rand() * 90;
  if (r < 300 && Math.cos(a) > 0.75) continue;
  tower(Math.sin(a) * r, Math.cos(a) * r, h, r < 300 ? 2 + rand() * 2 : 4 + rand() * 4, rand() * 0.25, rand() * TAU);
}
// 悬崖古殿（参考图左侧）
function cliffTemple(x, z, s, ry) {
  const g = new THREE.Group();
  const spire = new THREE.Mesh(rockGeo(4, 0.38, s * 0.9, s * 2.2, s * 0.8, x * 0.01), darkRock); spire.position.y = s * 1.6; g.add(spire);
  const cap = new THREE.Mesh(rockGeo(3, 0.5, s * 1.4, s * 0.9, s * 1.2, z * 0.01), rockMat); cap.position.set(s * 0.2, s * 3.5, 0); g.add(cap);
  for (let k = 0; k < 4; k++) {
    const w = s * (0.9 - k * 0.16), y = s * (1.2 + k * 0.42);
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, s * 0.28, w * 0.8), rockMat); body.position.set(s * 0.75, y, s * 0.2); g.add(body);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.85, s * 0.18, 4, 1), darkRock); roof.rotation.y = Math.PI / 4; roof.scale.z = 0.8; roof.position.set(s * 0.75, y + s * 0.22, s * 0.2); g.add(roof);
  }
  g.position.set(x, 0, z); g.rotation.y = ry; env.add(g); return g;
}
cliffTemple(-800, -560, 120, 0.6);
cliffTemple(900, -820, 150, -0.8);
cliffTemple(-420, 1000, 120, 2.6);

// 浮空岛
const islands = [];
for (let i = 0; i < 11; i++) {
  const a = rand() * TAU, r = 380 + rand() * 1100, s = 25 + rand() * 60;
  const g = new THREE.Group();
  const geo = rockGeo(3, 0.35, s, s * 1.5, s, i * 9.1);
  const p = geo.attributes.position;
  for (let k = 0; k < p.count; k++) { const y = p.getY(k); if (y > s * 0.3) p.setY(k, s * 0.3 + (y - s * 0.3) * 0.15); else p.setX(k, p.getX(k) * (0.5 + 0.5 * (y + s * 1.5) / (s * 1.8))), p.setZ(k, p.getZ(k) * (0.5 + 0.5 * (y + s * 1.5) / (s * 1.8))); }
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, rockMat));
  if (rand() < 0.6) { const t = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.12, s * 0.15, s * 0.9, 8), darkRock); t.position.set(s * 0.2, s * 0.75, 0); t.rotation.z = (rand() - 0.5) * 0.4; g.add(t); }
  g.position.set(Math.sin(a) * r, 260 + rand() * 520, Math.cos(a) * r);
  g.rotation.set((rand() - 0.5) * 0.4, rand() * TAU, (rand() - 0.5) * 0.4);
  g.userData = { y0: g.position.y, ph: rand() * TAU, sp: 0.1 + rand() * 0.15 };
  env.add(g); islands.push(g);
}

/* ---------------- 万灵金莲台 ---------------- */
const goldMat = new THREE.MeshStandardMaterial({ color: 0xe0ac55, metalness: 0.75, roughness: 0.32, emissive: 0x8a5418, emissiveIntensity: 0.6, side: THREE.DoubleSide });
function petalGeo(len, wid, cup) {
  const g = new THREE.PlaneGeometry(1, 1, 10, 16); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * 2, v = p.getY(i) + 0.5;           // x∈[-1,1], v∈[0,1]
    const w = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.05)), 0.75) * (1 - Math.pow(v, 6) * 0.9);
    const px = x * w * wid * 0.5;
    const pz = cup * (1 - x * x) * w * wid * 0.25 + Math.pow(v, 2) * len * 0.12;
    p.setXYZ(i, px, v * len, pz);
  }
  g.computeVertexNormals(); return g;
}
const lotus = new THREE.Group();
const LY = 14;
[[20, 62, 34, 1.15, 34], [16, 54, 30, 0.8, 26], [12, 44, 26, 0.45, 18], [9, 34, 20, 0.2, 10]].forEach(([n, len, wid, tilt, r], ring) => {
  const g = petalGeo(len, wid, 0.9);
  for (let i = 0; i < n; i++) {
    const a = (i + ring * 0.5) / n * TAU;
    const m = new THREE.Mesh(g, goldMat);
    m.position.set(Math.sin(a) * r, LY + ring * 2, Math.cos(a) * r);
    m.rotation.order = 'YXZ'; m.rotation.y = a; m.rotation.x = tilt;
    lotus.add(m);
  }
});
const pod = new THREE.Mesh(new THREE.CylinderGeometry(30, 26, 8, 40), goldMat); pod.position.y = LY + 4; lotus.add(pod);
[[95, 8, 4], [82, 8, 12]].forEach(([r, h, y]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 4, h, 8), darkRock); m.position.y = y; lotus.add(m); });
scene.add(lotus);

/* ---------------- 神女：深度浮雕双壳 ---------------- */
const godVert = /* glsl */`
  uniform sampler2D tDep,tDepB; uniform float uTime,uWind,uReveal,uBack,uTh,uW,uH;
  varying vec2 vUv; varying vec3 vN; varying vec3 vWP;
  float D(vec2 uv){ vec2 fu=uBack>0.5?vec2(1.0-uv.x,uv.y):uv; float df=texture2D(tDep,fu).r;
    if(uBack>0.5){ float db=texture2D(tDepB,uv).r; return mix(df,db,0.5)*step(0.02,df); } return df; }
  void main(){
    vUv=uv; vec3 p=position;
    float d=D(uv);
    p.z+=d*uTh;
    float e=1.0/256.0;
    float dx=D(uv+vec2(e,0.0))-D(uv-vec2(e,0.0)), dy=D(uv+vec2(0.0,e))-D(uv-vec2(0.0,e));
    vec3 n=normalize(vec3(-dx*uTh/(2.0*e*uW),-dy*uTh/(2.0*e*uH),1.0));
    // 衣袂长发随风
    float edge=1.0-smoothstep(0.1,0.6,d);
    float low=smoothstep(0.4,1.0,1.0-uv.y)*0.0+smoothstep(0.55,0.0,uv.y)+0.3;
    float side=smoothstep(0.08,0.5,abs(uv.x-0.5));
    float w=uWind*uReveal*edge*low*(0.4+side);
    p.x+=sin(uTime*0.9+uv.y*7.0+uv.x*3.0)*w*3.0;
    p.z+=sin(uTime*1.3+uv.y*9.0)*w*4.0;
    p.y+=sin(uTime*0.5)*0.8*uReveal;
    vec4 wp=modelMatrix*vec4(p,1.0); vWP=wp.xyz;
    vN=normalize(mat3(modelMatrix)*n);
    gl_Position=projectionMatrix*viewMatrix*wp;
  }`;
const godFrag = /* glsl */`
  uniform sampler2D tTrue,tStone,tRef; uniform float uTime,uReveal,uCrack,uGlow,uHover,uFlash,uAspect,uBack; uniform vec2 uOrbP;
  uniform vec3 uSunDir,uCam;
  varying vec2 vUv; varying vec3 vN; varying vec3 vWP;
  ${NOISE}
  vec4 despill(vec4 c){ float mg=min(c.r,c.b)-c.g; if(mg>0.0) c.rb-=mg; return c; }
  void main(){
    vec2 ru=uBack>0.5?vec2(1.0-vUv.x,vUv.y):vUv;
    float A=texture2D(tRef,ru).a;                     // 轮廓以正面为准
    if(A<0.45) discard;
    vec4 tc=despill(texture2D(tTrue,vUv)), sc=despill(texture2D(tStone,vUv));
    if(uBack>0.5){ vec4 fr=despill(texture2D(tRef,ru)); tc.rgb=mix(fr.rgb*0.55,tc.rgb,smoothstep(0.2,0.6,tc.a)); sc.rgb=mix(vec3(0.33,0.38,0.37),sc.rgb,smoothstep(0.2,0.6,sc.a)); }
    vec2 q=vec2(vUv.x*uAspect,vUv.y);
    float dist=length((vUv-uOrbP)*vec2(uAspect,1.0));
    float n=fbm(q*7.0);
    float front=uReveal*1.35-(dist*0.95+n*0.38);
    float m=smoothstep(-0.03,0.03,front);
    float e=vedge(q*16.0+n*1.5), e2=vedge(q*42.0+3.1);
    float grow=uCrack*1.4-(dist*0.8+fbm(q*3.0)*0.5);
    float crack=(1.0-smoothstep(0.0,0.045,e))*smoothstep(0.0,0.12,grow);
    crack+=(1.0-smoothstep(0.0,0.03,e2))*smoothstep(0.15,0.35,grow)*0.6;
    crack*=(1.0-m);
    vec3 col=mix(sc.rgb*(1.0+uHover*0.12),tc.rgb,m);
    // 立体光照：主光（背后金阳）轮廓光 + 正面补光
    vec3 N=normalize(vN); vec3 Vd=normalize(uCam-vWP);
    if(dot(N,Vd)<0.0) N=-N;
    float lam=max(dot(N,normalize(vec3(0.35,0.4,0.85))),0.0);
    float rim=pow(1.0-max(dot(N,Vd),0.0),3.0);
    float sunRim=max(dot(N,uSunDir),0.0);
    col*=0.72+0.38*lam;
    col+=vec3(1.0,0.82,0.55)*rim*(0.18+0.25*sunRim)*(0.6+0.4*m);
    float rimF=exp(-pow(front/0.02,2.0))*step(0.001,uReveal)*(1.0-step(0.999,uReveal));
    vec3 hot=mix(vec3(1.0,0.75,0.35),vec3(0.45,1.0,0.65),n);
    col+=hot*crack*(1.6+sin(uTime*9.0+n*20.0)*0.3);
    col+=hot*rimF*1.1;
    vec2 g=floor(q*180.0); float sp=h21(g+uBack*7.0); vec2 fc=fract(q*180.0)-0.5;
    float tw=step(0.985,sp)*pow(0.5+0.5*sin(uTime*(1.5+sp*4.0)+sp*40.0),6.0)*smoothstep(0.5,0.0,length(fc));
    col+=vec3(0.45,1.0,0.65)*tw*uGlow*m*1.6;
    col+=vec3(0.5,1.0,0.7)*exp(-dist*9.0)*uGlow*0.25*m*(1.0-uBack);
    col*=1.0+uGlow*0.03+uFlash*0.4;
    gl_FragColor=vec4(col,1.0);
  }`;
const sunDir = sun.position.clone().normalize();
function shell(back) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...S, tTrue: { value: back ? tBack : tGod }, tStone: { value: back ? tBackStone : tStone }, tRef: { value: tGod },
      tDep: { value: tDep }, tDepB: { value: tBackDep }, uBack: { value: back ? 1 : 0 }, uTh: { value: back ? TH_B : TH_F },
      uW: { value: GW }, uH: { value: GH }, uOrbP: { value: new THREE.Vector2(back ? 1 - ORB[0] : ORB[0], ORB[1]) },
      uSunDir: { value: back ? sunDir.clone() : sunDir.clone() }, uCam: { value: camera.position },
    },
    vertexShader: godVert, fragmentShader: godFrag, side: THREE.FrontSide,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(GW, GH, isMobile ? 110 : 190, isMobile ? 190 : 330), mat);
  m.position.set(0, gCY, 0);
  if (back) m.rotation.y = Math.PI;
  m.frustumCulled = false;
  scene.add(m); return m;
}
const godFront = shell(false), godBack = shell(true);
const shells = [godFront, godBack];

/* ---------------- 虹彩光晕（始终位于神女身后） ---------------- */
const haloU = { uScale: { value: 0.42 }, uAlpha: { value: 0.32 }, uPulse: { value: new THREE.Vector4(-1, -1, -1, -1) }, uShake: { value: 0 } };
const HALO_R = 112;
const halo = new THREE.Mesh(new THREE.PlaneGeometry(HALO_R * 3.2, HALO_R * 3.2), new THREE.ShaderMaterial({
  uniforms: { ...haloU, uTime: S.uTime },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`uniform float uScale,uAlpha,uTime,uShake; uniform vec4 uPulse; varying vec2 vUv; ${NOISE}
    void main(){ vec2 p=(vUv-0.5)*3.2; float ang=atan(p.y,p.x);
      float r=length(p)/max(uScale,0.01);
      r+=sin(ang*7.0+uTime*3.0)*0.006*uShake+sin(ang*13.0-uTime*5.0)*0.004*uShake;
      float band=(r-0.78)/0.34;
      float env=exp(-pow((r-0.95)/0.17,2.0));
      vec3 rainbow=hue(clamp(0.8-band*0.8,0.0,0.85))*env;
      rainbow*=0.94+0.06*sin(r*90.0);
      float inner=smoothstep(1.0,0.0,r);
      vec3 core=mix(vec3(0.9,0.8,0.6),vec3(1.0,0.84,0.5),smoothstep(0.7,0.0,r))*inner*inner*0.16;
      float outer=exp(-pow((r-1.1)/0.3,2.0))*0.07;
      float pulse=0.0;
      for(int i=0;i<4;i++){ float pr=uPulse[i]; if(pr>0.0){ float dr=r*uScale-pr; pulse+=exp(-pow(dr/0.03,2.0))*(1.0-smoothstep(0.6,1.8,pr)); } }
      float st=step(0.996,h21(floor(vUv*600.0)))*inner*(0.5+0.5*sin(uTime*3.0+h21(floor(vUv*600.0))*50.0));
      vec3 col=rainbow*0.45+core*0.8+vec3(0.9,0.8,0.6)*outer+vec3(0.6,1.0,0.8)*pulse*0.7+vec3(1.0,0.95,0.8)*st*0.6;
      gl_FragColor=vec4(col*uAlpha,1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
}));
const haloC = new V3(0, orbW.y - 10, 0);
scene.add(halo);

/* ---------------- 光球 / 法杖 ---------------- */
function glowBill(colorA, colorB, size) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 }, uTime: S.uTime, cA: { value: new THREE.Color(colorA) }, cB: { value: new THREE.Color(colorB) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(0.0,0.0,0.0,1.0); mv.xy+=position.xy; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`uniform float uI,uTime; uniform vec3 cA,cB; varying vec2 vUv; ${NOISE}
      void main(){ vec2 p=(vUv-0.5)*2.0; float r=length(p); float an=atan(p.y,p.x);
        float core=smoothstep(0.32,0.0,r); float ring=exp(-pow((r-0.3)/0.03,2.0));
        float swirl=fbm(vec2(an*2.0+uTime*0.8,r*6.0-uTime*1.5));
        float arcs=pow(fbm(vec2(an*4.0-uTime*2.0,r*3.0)),3.0)*smoothstep(0.75,0.3,r)*3.0;
        float glow=exp(-r*3.2);
        vec3 col=cB*core*(1.0+swirl)+cA*ring*1.2+cA*glow*0.7+cA*arcs;
        gl_FragColor=vec4(col*uI,1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  m.frustumCulled = false; scene.add(m); return m;
}
const orb = glowBill(0x3dff8a, 0xeaffef, 26); orb.position.copy(orbW);
const sA = uvW(STAFF[0][0], STAFF[0][1]), sB = uvW(STAFF[1][0], STAFF[1][1]); sA.z += 2; sB.z += 2;
const staffBeam = new THREE.Mesh(new THREE.PlaneGeometry(9, sA.distanceTo(sB)), new THREE.ShaderMaterial({
  uniforms: { uI: { value: 0 }, uTime: S.uTime },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform float uI,uTime; varying vec2 vUv;
    void main(){ float x=abs(vUv.x-0.5)*2.0; float core=exp(-x*x*60.0); float glow=exp(-x*x*6.0)*0.35;
      float flow=0.6+0.4*sin(vUv.y*40.0+uTime*8.0); float ends=smoothstep(0.0,0.08,vUv.y)*smoothstep(1.0,0.9,vUv.y);
      gl_FragColor=vec4(vec3(0.35,1.0,0.6)*(core*flow+glow)*ends*uI,1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
}));
staffBeam.position.copy(sA).add(sB).multiplyScalar(0.5);
staffBeam.rotation.z = Math.atan2(sB.y - sA.y, sB.x - sA.x) + Math.PI / 2;
scene.add(staffBeam);

/* ---------------- 碎石（真 3D，前后两面） ---------------- */
const NSH = Math.round(620 * Q);
const shGeo = new THREE.InstancedBufferGeometry(); shGeo.copy(new THREE.PlaneGeometry(1, 1));
{
  const a0 = new Float32Array(NSH * 4), a1 = new Float32Array(NSH * 4), a2 = new Float32Array(NSH * 4);
  let i = 0, guard = 0;
  while (i < NSH && guard++ < 60000) {
    const u = rand(), v = rand(); if (alphaAt(u, v) < 0.7) continue;
    const side = rand() < 0.62 ? 1 : -1;
    const dist = Math.hypot((u - ORB[0]) * gAspect, v - ORB[1]);
    const trig = (dist * 0.95 + 0.19) / 1.35;
    const p = uvW(u, v, side);
    a0.set([p.x, p.y, p.z + side * 0.6, trig], i * 4);
    const ang = Math.atan2(0.5 - v, (u - 0.5) * side) + (rand() - 0.5) * 1.4, sp = 10 + rand() * 34;
    a1.set([Math.cos(ang) * sp, Math.sin(ang) * sp * 0.7 + 6 * rand(), side * (14 + rand() * 50), u], i * 4);
    a2.set([rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1, v], i * 4);
    i++;
  }
  shGeo.setAttribute('aA', new THREE.InstancedBufferAttribute(a0, 4));
  shGeo.setAttribute('aV', new THREE.InstancedBufferAttribute(a1, 4));
  shGeo.setAttribute('aR', new THREE.InstancedBufferAttribute(a2, 4));
  shGeo.instanceCount = i;
}
const shardU = { uFly: { value: 0 }, uVis: { value: 0 } };
const shards = new THREE.Mesh(shGeo, new THREE.ShaderMaterial({
  uniforms: { ...shardU, uReveal: S.uReveal, uTime: S.uTime, tStone: { value: tStone }, uG: { value: new THREE.Vector2(GW, GH) } },
  vertexShader: /* glsl */`attribute vec4 aA,aV,aR; uniform float uReveal,uFly,uTime; uniform vec2 uG;
    varying vec2 vUv,vL; varying float vAmt,vSeed;
    vec3 rot(vec3 v,vec3 k,float a){ k=normalize(k); return v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.0-cos(a)); }
    void main(){
      float amt=smoothstep(aA.w,aA.w+0.32,uReveal); vAmt=amt; vSeed=fract(aV.w*91.7+aR.w*13.1); vL=uv;
      float s=2.6+vSeed*5.5;
      float fly=1.0-exp(-uFly*0.55);
      vec3 off=aV.xyz*fly*amt;
      off+=vec3(sin(uTime*0.4+vSeed*30.0),cos(uTime*0.33+vSeed*20.0),sin(uTime*0.27+vSeed*9.0))*6.0*amt*fly;
      off.y-=fly*fly*14.0*amt;
      vec3 lp=rot(vec3((uv-0.5)*s,0.0),aR.xyz+0.01,amt*(3.0*aR.x+uTime*0.6*sign(aR.y)));
      vec2 lu=(uv-0.5)*s/uG;
      vUv=vec2(aV.w+lu.x,aR.w-lu.y);
      gl_Position=projectionMatrix*viewMatrix*vec4(aA.xyz+off+lp,1.0);
    }`,
  fragmentShader: /* glsl */`uniform sampler2D tStone; uniform float uVis; varying vec2 vUv,vL; varying float vAmt,vSeed;
    void main(){ if(vAmt<0.01||uVis<0.01) discard;
      vec2 p=vL-0.5; float a=vSeed*6.2831; float d=-1.0;
      for(int i=0;i<5;i++){ float an=a+float(i)*1.31+sin(vSeed*float(i+3)*7.0)*0.6; d=max(d,dot(p,vec2(cos(an),sin(an)))-0.28-0.12*fract(vSeed*float(i+1)*13.7)); }
      if(d>0.0) discard;
      vec4 c=texture2D(tStone,vUv); float mg=min(c.r,c.b)-c.g; if(mg>0.0) c.rb-=mg;
      float edge=smoothstep(-0.07,0.0,d);
      vec3 col=(c.a>0.5?c.rgb:vec3(0.35,0.4,0.39))*1.1+vec3(1.0,0.78,0.42)*edge*1.2*(1.0-smoothstep(0.2,0.9,vAmt)+0.35);
      gl_FragColor=vec4(col,1.0); }`,
  side: THREE.DoubleSide,
}));
shards.frustumCulled = false; scene.add(shards);

/* ---------------- 云海 ---------------- */
function cloudTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  for (let i = 0; i < 80; i++) {
    const r = 16 + Math.random() * 58, px = 128 + (Math.random() - 0.5) * 130, py = 135 + (Math.random() - 0.5) * 80;
    const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const tCloud = cloudTex();
const clouds = [];
function cloud(x, y, z, s, op, warm) {
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tCloud, transparent: true, depthWrite: false, opacity: op, color: new THREE.Color().setRGB(0.62 + warm * 0.2, 0.6 + warm * 0.1, 0.58), fog: true }));
  m.position.set(x, y, z); m.scale.set(s * 1.6, s, 1); m.userData = { x0: x, z0: z, sp: (rand() - 0.5) * 0.06, ph: rand() * TAU };
  scene.add(m); clouds.push(m); return m;
}
for (let i = 0; i < 34 * (isMobile ? 0.6 : 1); i++) { const a = rand() * TAU, r = 90 + rand() * 120; cloud(Math.sin(a) * r, 1 + rand() * 12, Math.cos(a) * r, 40 + rand() * 60, 0.16 + rand() * 0.16, rand()); }
for (let i = 0; i < 40 * (isMobile ? 0.6 : 1); i++) { const a = rand() * TAU, r = 900 + rand() * 1500; cloud(Math.sin(a) * r, 40 + rand() * 260, Math.cos(a) * r, 300 + rand() * 520, 0.18 + rand() * 0.2, rand() * 0.5); }

/* ---------------- 法阵 / 英灵 / 凡人 ---------------- */
const rune = new THREE.Mesh(new THREE.CircleGeometry(190, 96), new THREE.ShaderMaterial({
  uniforms: { uA: { value: 0 }, uTime: S.uTime },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`uniform float uA,uTime; varying vec2 vUv; ${NOISE}
    void main(){ vec2 p=(vUv-0.5)*2.0; float r=length(p); float an=atan(p.y,p.x);
      float rings=exp(-pow((r-0.96)/0.006,2.0))+exp(-pow((r-0.9)/0.004,2.0))*0.8+exp(-pow((r-0.66)/0.006,2.0))+exp(-pow((r-0.6)/0.004,2.0))*0.7+exp(-pow((r-0.34)/0.006,2.0));
      float glyph=step(0.5,h21(vec2(floor((an+uTime*0.15)*40.0),floor(r*30.0))))*step(0.91,r)*step(r,0.95);
      glyph+=step(0.55,h21(vec2(floor((an-uTime*0.2)*28.0),3.0)))*step(0.61,r)*step(r,0.65);
      float spokes=pow(abs(cos(an*6.0+uTime*0.1)),80.0)*step(0.34,r)*step(r,0.6)*0.6;
      float reveal=1.0-smoothstep(uA*1.1-0.1,uA*1.1,r);
      float v=(rings+glyph*0.8+spokes)*smoothstep(1.0,0.97,r)*reveal;
      vec3 col=mix(vec3(1.0,0.75,0.35),vec3(0.5,1.0,0.7),0.35+0.25*sin(an*3.0+uTime));
      gl_FragColor=vec4(col*v*uA*0.7,1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
}));
rune.rotation.x = -Math.PI / 2; rune.position.y = 2.5; rune.renderOrder = 5; scene.add(rune);

const figFrag = /* glsl */`
  float sdBox(vec2 p,vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.0))+min(max(d.x,d.y),0.0); }
  float fig(vec2 uv){ vec2 p=vec2((uv.x-0.5)*1.1,uv.y*2.0);
    float head=length(p-vec2(0.0,1.7))-0.14;
    float t=clamp((p.y-0.05)/1.4,0.0,1.0);
    float body=sdBox(p-vec2(0.0,0.75),vec2(mix(0.24,0.09,pow(t,0.6)),0.7));
    float sh=sdBox(p-vec2(0.0,1.42),vec2(0.17,0.045));
    float spear=sdBox(p-vec2(0.26,1.05),vec2(0.012,1.0));
    return min(min(min(head,body),spear),sh); }`;
const NSP = Math.round(340 * Q);
const spGeo = new THREE.InstancedBufferGeometry(); spGeo.copy(new THREE.PlaneGeometry(1, 2));
{
  const a = new Float32Array(NSP * 4), b = new Float32Array(NSP * 4);
  for (let i = 0; i < NSP; i++) {
    const row = Math.floor(rand() * 8), r = 130 + row * 34 + rand() * 8, an = rand() * TAU;
    a.set([Math.sin(an) * r, 0, Math.cos(an) * r, 6 + rand() * 2], i * 4);
    b.set([row / 8 * 0.7 + rand() * 0.12, rand(), (rand() - 0.5) * 2, rand()], i * 4);
  }
  spGeo.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 4));
  spGeo.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4));
  spGeo.instanceCount = NSP;
}
const spU = { uRise: { value: 0 }, uAscend: { value: 0 } };
const spirits = new THREE.Mesh(spGeo, new THREE.ShaderMaterial({
  uniforms: { ...spU, uTime: S.uTime, uOrb: { value: orbW } },
  vertexShader: /* glsl */`attribute vec4 aP,aB; uniform float uRise,uAscend,uTime; uniform vec3 uOrb; varying vec2 vUv; varying float vA,vH;
    void main(){ vUv=uv;
      float r=smoothstep(aB.x,aB.x+0.25,uRise);
      float asc=smoothstep(aB.y*0.6,aB.y*0.6+0.4,uAscend);
      vec3 c=mix(aP.xyz,uOrb+vec3(aB.z*10.0,0.0,0.0),asc*asc);
      c.y+=(1.0-r)*-aP.w*1.6;
      float s=aP.w*(1.0-asc*0.7);
      vec4 mv=viewMatrix*vec4(c,1.0);
      mv.xy+=vec2((uv.x-0.5)*s*1.2,(uv.y)*s*2.2*(1.0+asc*5.0));
      vA=r*(1.0-smoothstep(0.85,1.0,asc))*(0.75+0.25*sin(uTime*3.0+aP.x)); vH=asc;
      gl_Position=projectionMatrix*mv; }`,
  fragmentShader: /* glsl */`varying vec2 vUv; varying float vA,vH; ${figFrag}
    void main(){ float d=fig(vUv); float core=smoothstep(0.02,-0.02,d); float glow=exp(-max(d,0.0)*14.0)*0.45;
      vec3 col=mix(vec3(0.55,1.0,0.8),vec3(1.0,0.9,0.6),vH);
      gl_FragColor=vec4(col*(core*0.4+glow*0.6)*smoothstep(0.0,0.3,vUv.y)*vA*0.65,1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
}));
spirits.frustumCulled = false; scene.add(spirits);

// 渺小凡人剪影（尺度参照）
const NPPL = 14;
const pGeo = new THREE.InstancedBufferGeometry(); pGeo.copy(new THREE.PlaneGeometry(1, 2));
{ const a = new Float32Array(NPPL * 4); for (let i = 0; i < NPPL; i++) { const an = (rand() - 0.5) * 2.4 + (i % 3 === 0 ? Math.PI : 0), r = 140 + rand() * 200; a.set([Math.sin(an) * r, 0, Math.cos(an) * r, 2.2 + rand() * 0.6], i * 4); } pGeo.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 4)); pGeo.instanceCount = NPPL; }
const people = new THREE.Mesh(pGeo, new THREE.ShaderMaterial({
  vertexShader: `attribute vec4 aP; varying vec2 vUv; void main(){ vUv=uv; vec4 mv=viewMatrix*vec4(aP.xyz,1.0); mv.xy+=vec2((uv.x-0.5)*aP.w*1.2,uv.y*aP.w*2.2); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying vec2 vUv; ${figFrag} void main(){ float d=fig(vUv); if(d>0.0) discard; gl_FragColor=vec4(0.05,0.045,0.05,1.0); }`,
}));
people.frustumCulled = false; scene.add(people);

/* ---------------- 粒子 ---------------- */
function pointsGeo(n, fill) { const g = new THREE.BufferGeometry(); const p = new Float32Array(n * 3), r = new Float32Array(n * 4); for (let i = 0; i < n; i++) fill(p, r, i); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aR', new THREE.BufferAttribute(r, 4)); return g; }
const dustU = { uA: { value: 0.5 } };
const dust = new THREE.Points(pointsGeo(Math.round(2200 * Q), (p, r, i) => { const a = rand() * TAU, rr = 30 + rand() * 420; p.set([Math.sin(a) * rr, rand() * 340, Math.cos(a) * rr], i * 3); r.set([rand(), rand(), rand(), rand()], i * 4); }), new THREE.ShaderMaterial({
  uniforms: { ...dustU, uTime: S.uTime, uGlow: S.uGlow, uPR: { value: renderer.getPixelRatio() } },
  vertexShader: `attribute vec4 aR; uniform float uTime,uGlow,uPR; varying float vA; varying vec3 vC;
    void main(){ vec3 p=position; float t=uTime*(0.4+aR.x*0.8);
      p.y=mod(p.y+t*(3.0+aR.y*6.0)*(1.0+uGlow*1.5),340.0);
      p.x+=sin(t*0.6+aR.z*20.0)*6.0; p.z+=cos(t*0.5+aR.w*20.0)*6.0;
      vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv;
      gl_PointSize=uPR*(0.8+aR.w*2.4)*(1.0+uGlow*0.6)*260.0/-mv.z;
      vA=max(0.0,0.4+0.6*sin(uTime*2.0+aR.x*40.0))*(0.35+uGlow*0.9);
      vC=aR.z>0.6?vec3(0.45,1.0,0.65):vec3(1.0,0.82,0.45); }`,
  fragmentShader: `uniform float uA; varying float vA; varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vC*a*a*vA*uA*2.0,1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
}));
dust.frustumCulled = false; scene.add(dust);
const rainU = { uA: { value: 0 } };
const rain = new THREE.Points(pointsGeo(Math.round(900 * Q), (p, r, i) => { const a = rand() * TAU, rr = 30 + rand() * 70; p.set([Math.sin(a) * rr, 30 + rand() * 20, Math.cos(a) * rr], i * 3); r.set([rand(), rand(), rand(), rand()], i * 4); }), new THREE.ShaderMaterial({
  uniforms: { ...rainU, uTime: S.uTime, uPR: { value: renderer.getPixelRatio() } },
  vertexShader: `attribute vec4 aR; uniform float uTime,uPR; varying float vA;
    void main(){ vec3 p=position; float ph=fract(uTime*(0.15+aR.x*0.2)+aR.y); p.y-=ph*p.y; p.xz*=1.0+ph*0.9;
      vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=uPR*(1.0+aR.z*2.0)*240.0/-mv.z; vA=sin(ph*3.14159)*(0.5+aR.w*0.5); }`,
  fragmentShader: `uniform float uA; varying float vA; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vec3(1.0,0.8,0.4)*a*vA*uA*1.8,1.0); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
}));
rain.frustumCulled = false; scene.add(rain);

/* ---------------- 镜头 ---------------- */
const cam = { yaw: 0, h: 8, dist: 290, yawT: 0, hT: 8, distT: 290, lastInput: -99, shake: 0, ty: 112 };
const H_MIN = 3, H_MAX = 260, D_MIN = 150, D_MAX = 700;
function fitView() {
  const a = innerWidth / innerHeight;
  camera.aspect = a;
  camera.fov = a < 1 ? clamp(2 * Math.atan(Math.tan(27 * Math.PI / 180) / a * 0.62) * 180 / Math.PI, 52, 78) : 52;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
}
fitView(); addEventListener('resize', fitView);
const tmpV = new V3();
function applyCamera(dt, t) {
  if (!CAPTURE && t - cam.lastInput > 8) cam.yawT += dt * 0.035;
  const k = 1 - Math.exp(-dt * 4);
  cam.yaw += (cam.yawT - cam.yaw) * k; cam.h += (cam.hT - cam.h) * k; cam.dist += (cam.distT - cam.dist) * k;
  const ty = cam.ty + (290 - cam.dist) * 0.12;
  camera.position.set(Math.sin(cam.yaw) * cam.dist, cam.h, Math.cos(cam.yaw) * cam.dist);
  if (cam.shake > 0) { camera.position.x += (Math.random() - 0.5) * cam.shake * 3; camera.position.y += (Math.random() - 0.5) * cam.shake * 3; }
  camera.lookAt(0, ty, 0);
  sky.position.copy(camera.position);
  // 光晕：始终在神女身后、面向镜头
  tmpV.copy(camera.position).sub(haloC).setY(0).normalize();
  halo.position.copy(haloC).addScaledVector(tmpV, -46);
  halo.quaternion.copy(camera.quaternion);
  orb.visible = Math.cos(cam.yaw) > -0.2;
  for (const s of shells) s.material.uniforms.uCam.value.copy(camera.position);
}

/* ---------------- 音频 ---------------- */
const audio = { ctx: null, master: null, voices: {}, started: false };
const VOICE = { l1: 'audio2/l1.mp3', l2: 'audio2/l2.mp3', l3: 'audio2/l3.mp3', l4: 'audio2/l4.mp3' };
async function initAudio() {
  if (audio.started || CAPTURE) return; audio.started = true;
  const ctx = audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = audio.master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  const drone = ctx.createGain(); drone.gain.value = 0; drone.connect(master);
  [55, 82.4, 110.2, 164.8].forEach((f, i) => { const o = ctx.createOscillator(); o.frequency.value = f; o.detune.value = (i - 1.5) * 6; const g = ctx.createGain(); g.gain.value = [0.5, 0.3, 0.18, 0.08][i]; o.connect(g).connect(drone); o.start(); });
  drone.gain.linearRampToValueAtTime(0.07, ctx.currentTime + 4);
  const nb = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate); const nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.6;
  const wg = ctx.createGain(); wg.gain.value = 0.05; ns.connect(bp).connect(wg).connect(master); ns.start();
  audio.wind = wg; audio.windF = bp; audio.noise = nb;
  for (const [k, u] of Object.entries(VOICE)) fetch(`${u}?${V}`).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(buf => audio.voices[k] = buf).catch(() => { });
}
function playVoice(k) { const a = audio; if (!a.ctx || !a.voices[k]) return; const s = a.ctx.createBufferSource(); s.buffer = a.voices[k]; const g = a.ctx.createGain(); g.gain.value = 1.25; s.connect(g).connect(a.master); s.start(); }
function sfx(type, gain = 1) {
  const a = audio; if (!a.ctx) return; const ctx = a.ctx, t = ctx.currentTime;
  const env = (node, peak, atk, dec) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak * gain, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + atk + dec); node.connect(g).connect(a.master); };
  const noise = (f, q, peak, atk, dec, type = 'lowpass') => { const s = ctx.createBufferSource(); s.buffer = a.noise; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); env(fl, peak, atk, dec); s.start(t, Math.random() * 2); s.stop(t + atk + dec + 0.1); };
  const tone = (f, peak, atk, dec, type = 'sine', f2) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + atk + dec); env(o, peak, atk, dec); o.start(t); o.stop(t + atk + dec + 0.1); };
  if (type === 'rumble') { noise(120, 0.7, 0.5, 0.6, 3.0); tone(38, 0.3, 0.5, 3.0); }
  if (type === 'crack') { noise(2400, 1.5, 0.25, 0.005, 0.25, 'highpass'); noise(600, 2, 0.2, 0.005, 0.4, 'bandpass'); }
  if (type === 'boom') { noise(200, 0.8, 0.8, 0.01, 2.2); tone(60, 0.6, 0.01, 1.8, 'sine', 28); }
  if (type === 'chime') { [523.25, 783.99, 1046.5, 1567.98].forEach((f, i) => tone(f, 0.08 / (i + 1), 0.01, 3.5)); }
  if (type === 'swell') { tone(220, 0.08, 2.0, 2.5, 'triangle'); tone(330, 0.06, 2.0, 2.5); tone(440, 0.04, 2.2, 2.5); }
  if (type === 'ping') { tone(1174.66, 0.05, 0.005, 1.4); tone(1760, 0.025, 0.005, 1.0); }
}

/* ---------------- 觉醒时间轴 ---------------- */
let seqT = -1; const SEQ_LEN = 31;
let flash = 0; const pulses = [-1, -1, -1, -1]; const pulse = i => { pulses[i] = 0.01; };
const EVENTS = [
  [0.0, () => { sfx('rumble'); sfx('crack'); }], [0.9, () => sfx('crack', 0.8)], [1.8, () => sfx('crack', 0.9)], [2.6, () => sfx('crack')],
  [2.9, () => playVoice('l1')], [3.4, () => { sfx('boom'); flash = 1; }], [5.2, () => sfx('chime')],
  [6.0, () => { pulse(0); sfx('swell'); }], [7.2, () => pulse(1)], [8.4, () => pulse(2)],
  [8.9, () => playVoice('l2')], [10.4, () => { sfx('boom', 0.6); sfx('chime', 0.7); }],
  [12.6, () => playVoice('l3')], [13.0, () => sfx('swell', 1.2)], [18.6, () => { sfx('chime', 0.8); pulse(3); }],
  [21.8, () => playVoice('l4')], [22.5, () => sfx('rumble', 0.7)], [27.6, () => sfx('crack', 0.5)],
];
let evIdx = 0;
function startSequence() { if (seqT >= 0) return false; seqT = 0; evIdx = 0; return true; }
function updateSequence(dt) {
  const t = seqT;
  let reveal = 0, crack = 0, glow = 0, haloS = 0.42, haloA = 0.32, orbI = 0.1, staffI = 0, wind = 0, runeA = 0, rise = 0, ascend = 0, rainA = 0, shake = 0, haloShake = 0;
  if (t >= 0) {
    crack = ss(0, 3.2, t) * (1 - ss(27.0, 29.5, t));
    reveal = ss(3.2, 6.0, t) * (1 - ss(23.8, 27.6, t));
    glow = ss(4.5, 8.0, t) * (1 - ss(22.0, 26.0, t));
    orbI = lerp(0.1, 0.75, ss(4.8, 7.0, t)) * (1 - ss(22.5, 26.5, t)) + 0.1 * ss(22.5, 26.5, t) + ss(10, 10.6, t) * (1 - ss(10.6, 12, t)) * 0.35;
    haloS = lerp(0.42, 1.0, ss(5.5, 9.5, t)) - ss(22.0, 26.5, t) * 0.58;
    haloA = lerp(0.32, 0.85, ss(5.0, 8.5, t)) - ss(22.5, 26.5, t) * 0.53;
    haloShake = ss(10, 11, t) * (1 - ss(19, 21, t));
    staffI = ss(9.8, 10.6, t) * (1 - ss(21.0, 24.0, t)) * 1.2;
    wind = ss(5.5, 9.0, t) * (1 - ss(22.5, 25.5, t)) * (1 + 0.6 * ss(13, 15, t) * (1 - ss(19, 21, t)));
    runeA = ss(10.4, 13.0, t) * (1 - ss(20.5, 23.5, t));
    rise = t < 21.8 ? lin(12.8, 17.5, t) : 0; ascend = t < 21.8 ? lin(18.6, 21.8, t) : 0;
    rainA = ss(10.4, 12, t) * (1 - ss(20, 23, t));
    shake = (ss(0, 3.2, t) * 0.25 + Math.exp(-Math.pow((t - 3.5) / 0.35, 2)) * 1.6 + Math.exp(-Math.pow((t - 10.5) / 0.3, 2)) * 0.6) * (t < 12 ? 1 : 0);
    while (evIdx < EVENTS.length && EVENTS[evIdx][0] <= t) { EVENTS[evIdx][1](); evIdx++; }
    shardU.uFly.value = Math.max(0, t - 3.2);
    shardU.uVis.value = (1 - ss(7.5, 10.5, t)) + ss(21.8, 23.6, t);
    seqT += dt; if (seqT > SEQ_LEN) { seqT = -1; shardU.uFly.value = 0; shardU.uVis.value = 0; }
  }
  S.uReveal.value = reveal; S.uCrack.value = crack; S.uGlow.value = glow; S.uWind.value = wind;
  haloU.uScale.value = haloS; haloU.uAlpha.value = haloA; haloU.uShake.value = haloShake;
  orb.material.uniforms.uI.value = orbI; staffBeam.material.uniforms.uI.value = staffI;
  rune.material.uniforms.uA.value = runeA; spU.uRise.value = rise; spU.uAscend.value = ascend; rainU.uA.value = rainA;
  cam.shake = shake;
  for (let i = 0; i < 4; i++) if (pulses[i] > 0) { pulses[i] += dt * 0.55; if (pulses[i] > 2) pulses[i] = -1; }
  haloU.uPulse.value.set(...pulses);
  flash = Math.max(0, flash - dt * 1.6); S.uFlash.value = flash;
  divine.intensity = glow * 900 + flash * 1500;
  groundMat.emissiveIntensity = 0.25 + glow * 0.35 + flash * 0.5;
  goldMat.emissiveIntensity = 0.6 + glow * 0.5;
  sun.intensity = 2.2 + flash * 2;
  bloom.strength = 0.4 + glow * 0.3 + flash * 0.7;
  dustU.uA.value = 0.45 + glow * 0.3;
  if (audio.wind) { audio.wind.gain.value = 0.04 + wind * 0.06; audio.windF.frequency.value = 380 + wind * 300; }
}

/* ---------------- 交互 ---------------- */
const raycaster = new THREE.Raycaster(); const ndc = new THREE.Vector2();
const tapEl = document.getElementById('tap');
function tapFx(x, y) { tapEl.style.left = x + 'px'; tapEl.style.top = y + 'px'; tapEl.animate([{ opacity: 0.95, transform: 'scale(0.3)' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 750, easing: 'cubic-bezier(.2,.7,.3,1)' }); }
function hitGoddess(cx, cy) {
  ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  for (const h of raycaster.intersectObjects(shells)) {
    const u = h.object === godBack ? 1 - h.uv.x : h.uv.x;
    if (alphaAt(u, 1 - h.uv.y) > 0.4) return true;
  }
  return false;
}
let drag = null, hoverTarget = 0; const pts = new Map(); const el = renderer.domElement;
const dist2 = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
el.addEventListener('pointerdown', e => {
  initAudio(); el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  drag = { x: e.clientX, y: e.clientY, moved: 0, pinch: pts.size === 2 ? dist2() : 0, d0: cam.distT }; cam.lastInput = simT;
});
el.addEventListener('pointermove', e => {
  if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (drag) {
    if (pts.size >= 2 && drag.pinch) { cam.distT = clamp(drag.d0 * drag.pinch / dist2(), D_MIN, D_MAX); drag.moved = 99; }
    else { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy);
      cam.yawT -= dx * 0.005; cam.hT = clamp(cam.hT + dy * 0.6, H_MIN, H_MAX); }
    drag.x = e.clientX; drag.y = e.clientY; cam.lastInput = simT;
  } else { hoverTarget = seqT < 0 && hitGoddess(e.clientX, e.clientY) ? 1 : 0; el.style.cursor = hoverTarget ? 'pointer' : 'grab'; }
});
const up = e => {
  pts.delete(e.pointerId);
  if (drag && drag.moved < 10) { tapFx(e.clientX, e.clientY); if (hitGoddess(e.clientX, e.clientY)) startSequence(); else sfx('ping'); }
  if (pts.size === 0) drag = null;
};
el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
el.addEventListener('wheel', e => { cam.distT = clamp(cam.distT * (1 + e.deltaY * 0.0008), D_MIN, D_MAX); cam.lastInput = simT; }, { passive: true });

/* ---------------- 主循环 ---------------- */
let simT = 0;
function step(dt) {
  simT += dt; S.uTime.value = simT;
  S.uHover.value += (hoverTarget - S.uHover.value) * Math.min(1, dt * 6);
  updateSequence(dt);
  for (const g of islands) { const u = g.userData; g.position.y = u.y0 + Math.sin(simT * u.sp + u.ph) * 8; g.rotation.y += dt * 0.01; }
  for (const c of clouds) { const u = c.userData; c.position.x = u.x0 + Math.sin(simT * u.sp + u.ph) * 15; }
  applyCamera(dt, simT);
  composer.render();
}
if (DEBUG_T !== null) { startSequence(); for (let t = 0; t < DEBUG_T; t += 1 / 30) { simT += 1 / 30; S.uTime.value = simT; updateSequence(1 / 30); } }
window.__advance = dt => step(dt);
window.__setCam = (yaw = 0, h = 8, dist = 290) => { cam.yaw = cam.yawT = yaw; cam.h = cam.hT = h; cam.dist = cam.distT = dist; };
window.__click = () => startSequence();
window.__tap = (u, v) => tapFx(u * innerWidth, v * innerHeight);
const veil = document.getElementById('veil');
let last = performance.now();
function loop(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; step(dt); requestAnimationFrame(loop); }
if (CAPTURE) { veil.style.display = 'none'; step(1 / 30); window.__ready = true; }
else { step(0.016); requestAnimationFrame(() => { veil.style.opacity = 0; }); requestAnimationFrame(loop); }
document.addEventListener('visibilitychange', () => { if (audio.ctx) document.hidden ? audio.ctx.suspend() : audio.ctx.resume(); });
