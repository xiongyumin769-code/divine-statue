import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildGoddess } from './goddess.js?v=6';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =====================================================================
   莲华元君 · 3D 立体版
   神女：深度估计浮雕（前后双壳，可 360° 环绕）
   场景：真 3D 大地 / 废墟 / 浮岛 / 金莲台 / 云海 / 天穹
   ===================================================================== */
const V = 'v=6';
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
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth * (isMobile ? 0.5 : 1), innerHeight * (isMobile ? 0.5 : 1)), 0.4, 0.5, 0.95);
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
const [tSky, tGround, tRock, imgSky] = await Promise.all([
  loadTex('tex/sky.webp'), loadTex('tex/ground_tile.webp'), loadTex('tex/rock_tile.webp'), loadImg('tex/sky.webp'),
]);
function sampler(img, w) {
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * img.height / img.width);
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  return (u, v, ch = 3) => { const px = clamp(Math.floor(u * c.width), 0, c.width - 1), py = clamp(Math.floor(v * c.height), 0, c.height - 1); return d[(py * c.width + px) * 4 + ch] / 255; };
}
const skyAt = sampler(imgSky, 64);
const fogCol = new THREE.Color();
{ let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < 64; i++) for (const v of [0.9, 0.95, 0.99]) { r += skyAt(i / 64, v, 0); g += skyAt(i / 64, v, 1); b += skyAt(i / 64, v, 2); n++; }
  fogCol.setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace).multiplyScalar(0.5); }
const skyTop = new THREE.Color(); { let r = 0, g = 0, b = 0; for (let i = 0; i < 64; i++) { r += skyAt(i / 64, 0.01, 0); g += skyAt(i / 64, 0.01, 1); b += skyAt(i / 64, 0.01, 2); } skyTop.setRGB(r / 64, g / 64, b / 64, THREE.SRGBColorSpace); }
scene.fog = new THREE.FogExp2(fogCol, 0.00015);
scene.background = fogCol;

/* ---------------- 全局 uniforms ---------------- */
const S = {
  uTime: { value: 0 }, uReveal: { value: 0 }, uCrack: { value: 0 }, uGlow: { value: 0 }, uHover: { value: 0 },
  uWind: { value: 0 }, uFlash: { value: 0 },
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
      c*=0.86+uFlash*0.3;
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
const divine = new THREE.PointLight(0x7dffb0, 0, 900, 1.2); divine.position.set(0, 180, 20); scene.add(divine);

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
  const a = rand() * TAU, r = rand() < 0.4 ? 280 + rand() * 160 : 700 + rand() * 900, s = r < 500 ? 2 + rand() * 4 : 4 + rand() * rand() * 16;
  addM(rockGeo(2, 0.4, s * (0.8 + rand()), s * (0.4 + rand() * 0.7), s * (0.8 + rand()), i), rockMat, Math.sin(a) * r, s * 0.15, Math.cos(a) * r, 0, rand() * TAU);
}
// 两侧嶙峋山脊（参考图左右暗色岩坡）
for (let i = 0; i < 26; i++) {
  const a = rand() * TAU, r = 1700 + rand() * 900, s = 30 + rand() * 50;
  addM(rockGeo(3, 0.45, s * 1.8, s * (0.35 + rand() * 0.4), s * 1.5, i * 3.3), darkRock, Math.sin(a) * r, s * 0.05, Math.cos(a) * r, 0, rand() * TAU);
}
// 远方群峰
for (let i = 0; i < 34; i++) {
  const a = (i / 34) * TAU + rand() * 0.15, r = 3600 + rand() * 900, h = 160 + rand() * 360;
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
tower(1050, -900, 210, 16, 0.16, 1.1);
tower(-1100, -500, 130, 10, 0.05, 0.3);
tower(1200, 650, 170, 14, 0.12, -2.2);
tower(-1150, 800, 190, 15, 0.1, 2.6);
tower(-300, -1350, 150, 12, 0.08, 0.8);
for (let i = 0; i < 26; i++) { // 断柱
  const a = rand() * TAU, r = 480 + rand() * 700, h = 14 + rand() * 40;
  if (r < 700 && Math.cos(a) > 0.8) continue;
  tower(Math.sin(a) * r, Math.cos(a) * r, h, 2 + rand() * 3, rand() * 0.25, rand() * TAU);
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
cliffTemple(-1500, -1100, 70, 0.6);
cliffTemple(1700, -1500, 85, -0.8);
cliffTemple(-800, 1900, 70, 2.6);

// 浮空岛
const islands = [];
for (let i = 0; i < 11; i++) {
  const a = rand() * TAU, r = 700 + rand() * 1500, s = 15 + rand() * 35;
  const g = new THREE.Group();
  const geo = rockGeo(3, 0.35, s, s * 1.5, s, i * 9.1);
  const p = geo.attributes.position;
  for (let k = 0; k < p.count; k++) { const y = p.getY(k); if (y > s * 0.3) p.setY(k, s * 0.3 + (y - s * 0.3) * 0.15); else p.setX(k, p.getX(k) * (0.5 + 0.5 * (y + s * 1.5) / (s * 1.8))), p.setZ(k, p.getZ(k) * (0.5 + 0.5 * (y + s * 1.5) / (s * 1.8))); }
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, rockMat));
  if (rand() < 0.6) { const t = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.12, s * 0.15, s * 0.9, 8), darkRock); t.position.set(s * 0.2, s * 0.75, 0); t.rotation.z = (rand() - 0.5) * 0.4; g.add(t); }
  g.position.set(Math.sin(a) * r, 420 + rand() * 700, Math.cos(a) * r);
  g.rotation.set((rand() - 0.5) * 0.4, rand() * TAU, (rand() - 0.5) * 0.4);
  g.userData = { y0: g.position.y, ph: rand() * TAU, sp: 0.1 + rand() * 0.15 };
  env.add(g); islands.push(g);
}

/* ---------------- 莲华元君：程序化精雕 3D 神女 ---------------- */
const GU = {
  uTime: S.uTime, uCrack: S.uCrack, uReveal: S.uReveal, uDivine: S.uGlow, uFlash: S.uFlash, uHover: S.uHover, uWind: S.uWind,
  uSunDir: { value: new V3(0.45, 0.62, 0.66).normalize() }, uSunCol: { value: new V3(1.0, 0.9, 0.78) },
  uSkyCol: { value: new V3(0.46, 0.48, 0.52) }, uGroundCol: { value: new V3(0.17, 0.15, 0.13) },
  uRimCol: { value: new V3(0.75, 0.62, 0.42) }, uFogCol: { value: new V3(fogCol.r, fogCol.g, fogCol.b) }, uFogDensity: { value: 0.00022 },
};
const K = 2.6;   // 神像尺度（巨物）
const G = buildGoddess({ uniforms: GU, scale: K });
scene.add(G.root);
G.update(-1, 0, 0);

/* ---------------- 虹彩光晕（多层：色散彩虹环 + 金色细环 + 符文环 + 神光放射 + 星辉） ---------------- */
const haloU = { uScale: { value: 0.4 }, uAlpha: { value: 0.3 }, uPulse: { value: new THREE.Vector4(-1, -1, -1, -1) }, uShake: { value: 0 }, uSpin: { value: 0 } };
const HALO_R = 68 * K;
const halo = new THREE.Mesh(new THREE.PlaneGeometry(HALO_R * 3.4, HALO_R * 3.4), new THREE.ShaderMaterial({
  uniforms: { ...haloU, uTime: S.uTime },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`uniform float uScale,uAlpha,uTime,uShake,uSpin; uniform vec4 uPulse; varying vec2 vUv; ${NOISE}
    void main(){
      vec2 p=(vUv-0.5)*3.4; float ang=atan(p.y,p.x);
      float r=length(p)/max(uScale,0.01);
      float wob=(fbm(vec2(ang*2.5+uTime*0.15,uTime*0.2))-0.5)*0.025+sin(ang*7.0+uTime*3.0)*0.007*uShake;
      float rr=r+wob;
      // 1. 色散彩虹环：多条带高斯叠加，外红内紫，柔和过渡
      vec3 spec=vec3(0.0);
      for(int k=0;k<11;k++){ float fk=float(k)/10.0; float c=1.08-fk*0.26; spec+=hue(clamp(fk*0.78,0.0,0.8))*exp(-pow((rr-c)/0.042,2.0)); }
      spec=mix(vec3(dot(spec,vec3(0.3333))),spec,0.85)*0.22;
      float bright=0.78+0.22*sin(ang*2.0+uTime*0.35)+0.18*smoothstep(0.0,1.0,sin(ang));
      spec*=bright;
      // 2. 金色细环（锐利）+ 外圈银环
      float thin=exp(-pow((rr-0.80)/0.0045,2.0))*0.85+exp(-pow((rr-0.835)/0.0025,2.0))*0.35+exp(-pow((rr-1.16)/0.003,2.0))*0.4;
      // 3. 符文环：旋转的古篆刻度
      float a2=ang/6.2831853+uSpin; float cell=floor(a2*260.0); float fa=fract(a2*260.0);
      float glyph=step(0.45,h21(vec2(cell,7.0)))*step(0.2,fa)*step(fa,0.8);
      float gy=(rr-0.742)/0.011; float rune=glyph*step(abs(gy),1.0)*(0.5+0.5*step(0.5,h21(vec2(cell,floor(gy*2.0+2.0)))));
      rune+=exp(-pow((rr-0.758)/0.0018,2.0))*0.6+exp(-pow((rr-0.726)/0.0018,2.0))*0.6;
      rune+=step(0.97,fract(a2*36.0))*exp(-pow((rr-0.742)/0.02,2.0))*0.5;
      // 4. 内层柔光：淡青→暖金
      float inner=smoothstep(0.86,0.0,r);
      vec3 core=mix(vec3(0.55,0.9,0.85),vec3(1.0,0.86,0.58),smoothstep(0.75,0.15,r))*pow(inner,1.4)*0.09;
      // 5. 神光放射
      float rays=pow(vnoise(vec2(ang*9.0+uTime*0.05,uTime*0.1))*vnoise(vec2(ang*23.0-uTime*0.08,3.0)),1.5);
      rays*=smoothstep(1.7,0.4,r)*smoothstep(0.1,0.5,r)*0.2;
      // 6. 外围暖雾
      float haze=exp(-pow((r-1.0)/0.38,2.0))*0.03;
      // 7. 扩散神波
      float pulse=0.0; for(int i=0;i<4;i++){ float pr=uPulse[i]; if(pr>0.0){ pulse+=exp(-pow((r*uScale-pr)/0.025,2.0))*(1.0-smoothstep(0.5,1.8,pr)); } }
      // 8. 环绕星辉
      vec2 pc=vec2(ang*30.0/6.2831853+uTime*0.05*30.0,rr*26.0); vec2 ci=floor(pc); float sh=h21(ci);
      float star=step(0.86,sh)*smoothstep(0.35,0.0,length(fract(pc)-0.5))*(0.4+0.6*sin(uTime*3.0+sh*60.0))*smoothstep(1.3,0.6,abs(rr-0.95)*3.0);
      vec3 gold=vec3(1.0,0.85,0.55);
      vec3 col=spec+gold*thin*0.7+gold*rune*0.4+core+vec3(1.0,0.9,0.7)*rays*0.7+vec3(0.9,0.8,0.6)*haze+vec3(0.6,1.0,0.8)*pulse*0.35+vec3(1.0,0.97,0.88)*max(star,0.0)*0.7;
      gl_FragColor=vec4(col*uAlpha,1.0);
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
}));
halo.frustumCulled = false;
scene.add(halo);

/* ---------------- 光球 / 宝珠辉光 ---------------- */
function glowBill(colorA, colorB, size) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 }, uTime: S.uTime, cA: { value: new THREE.Color(colorA) }, cB: { value: new THREE.Color(colorB) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(0.0,0.0,0.0,1.0); mv.xy+=position.xy; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`uniform float uI,uTime; uniform vec3 cA,cB; varying vec2 vUv; ${NOISE}
      void main(){ vec2 p=(vUv-0.5)*2.0; float r=length(p); float an=atan(p.y,p.x);
        float core=smoothstep(0.3,0.0,r); float ring=exp(-pow((r-0.3)/0.025,2.0));
        float swirl=fbm(vec2(an*2.0+uTime*0.8,r*6.0-uTime*1.5));
        float arcs=pow(fbm(vec2(an*4.0-uTime*2.0,r*3.0)),3.0)*smoothstep(0.75,0.3,r)*3.0;
        vec3 col=cB*core*(1.0+swirl)+cA*ring*1.1+cA*exp(-r*3.4)*0.6+cA*arcs;
        gl_FragColor=vec4(col*uI,1.0); }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  m.frustumCulled = false; scene.add(m); return m;
}
const orb = glowBill(0x3dff8a, 0xeaffef, 14 * K);

/* =====================================================================
   第一版技能光效：通天神柱 · 金翠神波 · 灵罩 · 月牙剑气 · 挥剑拖尾 · 万剑归宗 · 苍穹引剑
   （在 fx 组内以“神像本地单位”构建，整体按神像尺度 K 放大）
   ===================================================================== */
const fx = new THREE.Group(); fx.scale.setScalar(K); scene.add(fx);
const additive = (uniforms, fs, vs = null, side = THREE.DoubleSide) => new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side, fog: false,
  vertexShader: vs || `varying vec2 vUv; varying vec3 vWP; varying vec3 vN; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vWP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: fs,
});
const easeOut = t => 1 - Math.pow(1 - t, 3), easeIn = t => t * t * t, easeIO2 = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
// 通天神光柱
const uPillar = { value: 0 };
const pillarFS = amp => `uniform float uTime, uAmp; varying vec2 vUv; varying vec3 vWP; varying vec3 vN; ${NOISE}
  void main(){ vec3 V=normalize(cameraPosition-vWP); float core=pow(abs(dot(normalize(vN),V)),1.7);
    float st=0.6+0.4*vnoise(vec2(vUv.x*14.0,vUv.y*40.0-uTime*3.0));
    float fade=pow(1.0-vUv.y,2.5)*smoothstep(0.0,0.018,vUv.y);
    vec3 col=mix(vec3(0.32,0.92,0.72),vec3(1.0,0.88,0.62),core)*core*st*fade*uAmp*${amp};
    gl_FragColor=vec4(col,1.0); }`;
const pillar = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 3000, 32, 1, true), additive({ uTime: S.uTime, uAmp: uPillar }, pillarFS('0.5')));
pillar.position.set(0, 160 + 1500, -18); fx.add(pillar);
const pillar2 = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 3000, 32, 1, true), additive({ uTime: S.uTime, uAmp: uPillar }, pillarFS('0.18')));
pillar2.position.copy(pillar.position); fx.add(pillar2);
pillar.frustumCulled = pillar2.frustumCulled = false;

const fxList = [];
const ringFS = `uniform float uAmp; varying vec2 vUv;
  void main(){ vec2 p=vUv*2.0-1.0; float r=length(p); if(r>1.0) discard;
    float band=exp(-pow((r-0.96)/0.022,2.0)); float tr=smoothstep(0.55,0.96,r)*step(r,0.96)*0.24;
    vec3 col=mix(vec3(1.0,0.78,0.36),vec3(0.30,0.95,0.72),0.38)*(band*2.0+tr)+vec3(1.0,0.96,0.86)*band*band*1.2;
    gl_FragColor=vec4(col*uAmp,1.0); }`;
function spawnAirRing(y, maxR, dur, amp = 1, x = 0, z = 0) {
  const u = { uAmp: { value: 0 } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(u, ringFS)); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); fx.add(m);
  fxList.push({ t0: simT, dur, m, upd: k => { const s = easeOut(k) * maxR + 5; m.scale.set(s, s, 1); u.uAmp.value = amp * (1 - k) * Math.min(1, k * 12); } });
}
function spawnShell(maxR, dur, amp = 1) {
  const u = { uAmp: { value: 0 }, uTime: S.uTime };
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), additive(u, `uniform float uAmp, uTime; varying vec3 vWP; varying vec3 vN; ${NOISE}
    void main(){ vec3 V=normalize(cameraPosition-vWP); float f=pow(1.0-abs(dot(normalize(vN),V)),2.6); float n=vnoise(vWP.xy*0.004+uTime*0.6);
      vec3 c=mix(vec3(1.0,0.80,0.38),vec3(0.28,0.95,0.72),n*0.55);
      gl_FragColor=vec4(c*f*(0.45+0.85*n)*uAmp*1.3,1.0); }`));
  m.position.set(0, 115, 0); fx.add(m);
  fxList.push({ t0: simT, dur, m, upd: k => { const s = easeOut(k) * maxR + 10; m.scale.setScalar(s); u.uAmp.value = amp * (1 - k) * (1 - k) * Math.min(1, k * 10); } });
}
function spawnCrescent() {
  const u = { uAmp: { value: 0 } };
  const g = new THREE.Group(); g.rotation.z = -0.58; g.position.set(0, 102, 18); fx.add(g);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(u, `uniform float uAmp; varying vec2 vUv;
    void main(){ vec2 p=vUv*2.0-1.0; float r=length(p); float a=atan(p.y,p.x)-1.5708;
      float tp=smoothstep(1.25,0.1,abs(a)); float w=0.10*tp+0.004;
      float band=exp(-pow((r-0.86)/w,2.0))*step(abs(a),1.3); float core=exp(-pow((r-0.88)/(w*0.35),2.0))*step(abs(a),1.3);
      vec3 col=vec3(0.25,0.95,0.72)*band*1.5*tp+vec3(1.0,0.92,0.68)*core*2.2*tp;
      gl_FragColor=vec4(col*uAmp,1.0); }`));
  m.rotation.x = Math.PI / 2; g.add(m);
  fxList.push({ t0: simT, dur: 1.6, m: g, upd: k => { const e = easeOut(k); const s = 38 + e * 290; m.scale.set(s, s, 1); g.position.z = 18 + e * 185; g.position.y = 102 + e * 65; u.uAmp.value = (1 - k) * (1 - k) * Math.min(1, k * 15) * 0.9; } });
}
function spawnSkySword(targetL) {
  const start = targetL.clone().add(new V3((rand() - 0.5) * 240, 280 + rand() * 130, (rand() - 0.5) * 160));
  const dir = targetL.clone().sub(start).normalize();
  const u = { uAmp: { value: 1 } };
  const g = new THREE.Group();
  const beamM = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 92), additive(u, `uniform float uAmp; varying vec2 vUv;
    void main(){ float x=1.0-abs(vUv.x*2.0-1.0); float y=pow(vUv.y,1.8)*smoothstep(1.0,0.88,vUv.y);
      vec3 col=mix(vec3(0.22,0.95,0.68),vec3(1.0,0.94,0.75),x*vUv.y)*pow(x,2.2)*y*2.3;
      gl_FragColor=vec4(col*uAmp,1.0); }`));
  const b2 = beamM.clone(); b2.rotation.y = Math.PI / 2; g.add(beamM, b2);
  g.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir); fx.add(g);
  fxList.push({ t0: simT, dur: 1.15, m: g, upd: k => { g.position.lerpVectors(start, targetL, easeOut(Math.min(1, k * 1.35))); u.uAmp.value = (1 - k) * Math.min(1, k * 10); } });
  const t0 = simT; let spawned = false;
  fxList.push({ t0, dur: 1.0, m: null, upd: k => { if (!spawned && k > 0.7) { spawned = true; spawnAirRing(targetL.y + 0.5, 70, 1.4, 1.0, targetL.x, targetL.z); sfx('boom', 0.35); } } });
}
function updateFx() {
  for (let i = fxList.length - 1; i >= 0; i--) {
    const f = fxList[i]; const k = (simT - f.t0) / f.dur;
    if (k < 0) continue;
    if (k >= 1) { if (f.m) { fx.remove(f.m); f.m.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); } fxList.splice(i, 1); continue; }
    f.upd(k);
  }
}
// 挥剑丝光拖尾（世界坐标）
const TRAIL_N = 14;
const trailPos = new Float32Array(TRAIL_N * 2 * 3), trailA = new Float32Array(TRAIL_N * 2);
const trailHist = Array.from({ length: TRAIL_N }, () => [new V3(), new V3()]);
const trailGeo = new THREE.BufferGeometry();
{ const idx = []; for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  for (let i = 0; i < TRAIL_N; i++) { trailA[i * 2] = trailA[i * 2 + 1] = 1 - i / (TRAIL_N - 1); }
  const tb = new Float32Array(TRAIL_N * 2); for (let i = 0; i < TRAIL_N; i++) { tb[i * 2] = 0; tb[i * 2 + 1] = 1; }
  trailGeo.setAttribute('aB', new THREE.BufferAttribute(tb, 1)); trailGeo.setIndex(idx);
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage)); trailGeo.setAttribute('aA', new THREE.BufferAttribute(trailA, 1)); }
const uTrail = { value: 0 };
const trail = new THREE.Mesh(trailGeo, additive({ uTrail }, `uniform float uTrail; varying float vA; varying float vB; void main(){ vec3 c=mix(vec3(0.22,0.95,0.68),vec3(1.0,0.90,0.62),vA*vB); gl_FragColor=vec4(c*pow(vA,2.2)*pow(vB,2.5)*uTrail*0.92,1.0); }`,
  `attribute float aA; attribute float aB; varying float vA; varying float vB; void main(){ vA=aA; vB=aB; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`));
trail.frustumCulled = false; scene.add(trail);
let trailInit = false;
function updateTrail() {
  if (!trailInit) { for (const h of trailHist) { h[0].copy(G.bladeBaseW); h[1].copy(G.bladeTipW); } trailInit = true; }
  const last = trailHist.pop(); last[0].copy(G.bladeBaseW); last[1].copy(G.bladeTipW); trailHist.unshift(last);
  for (let i = 0; i < TRAIL_N; i++) { const [a, b] = trailHist[i]; trailPos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6); }
  trailGeo.attributes.position.needsUpdate = true;
}
// 万千翠玉流金飞剑
const SWORD_N = Math.floor(1150 * Q);
const miniSwordGeo = (() => {
  const parts = [];
  const withColor = (g, fn) => { const pos = g.attributes.position, c = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { const v = fn(pos.getY(i)); c.set([v, v, v], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); if (!g.index) g.setIndex([...Array(pos.count).keys()]); return g; };
  const bl = new THREE.LatheGeometry([[0.50, 0], [0.42, 5.6], [0.01, 7.8]].map(([r, y]) => new THREE.Vector2(r, y)), 4); bl.scale(1, 1, 0.28); parts.push(withColor(bl, () => 1));
  parts.push(withColor(new THREE.BoxGeometry(1.85, 0.30, 0.42), () => 1));
  const gp = new THREE.CylinderGeometry(0.14, 0.14, 1.5, 5); gp.translate(0, -0.9, 0); parts.push(withColor(gp, () => 0.8));
  for (const rot of [0, Math.PI / 2]) { const t = new THREE.PlaneGeometry(0.76, 11, 1, 4); t.translate(0, -5.5, 0); t.rotateY(rot); parts.push(withColor(t, y => Math.pow(1 + y / 11, 2) * 0.09)); }
  for (const p of parts) for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) p.deleteAttribute(k);
  return mergeGeometries(parts);
})();
const swordsMesh = new THREE.InstancedMesh(miniSwordGeo, new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(0.65, 0.62, 0.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }), SWORD_N);
swordsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); swordsMesh.frustumCulled = false; fx.add(swordsMesh);
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
const SW = [];
{
  const cJade = new THREE.Color(0.32, 0.98, 0.74), cGold = new THREE.Color(1.0, 0.82, 0.44), c = new THREE.Color();
  for (let i = 0; i < SWORD_N; i++) {
    const r0 = rand(); const d = { type: r0 < 0.62 ? 0 : r0 < 0.86 ? 1 : 2, a0: rand() * TAU, ph: rand() * TAU, bf: 0.25 + rand() * 0.75 };
    if (d.type === 0) { d.r = 72 + 375 * Math.sqrt(rand()); d.h = 100 + (d.r - 72) * 0.22 + rand() * 45; d.w = 0.5 * Math.sqrt(150 / d.r); }
    else if (d.type === 1) { const L = Math.floor(rand() * 3); d.r = 96 + L * 25 + rand() * 8; d.w = 0.34 * (L % 2 ? -1 : 1); d.dz = -36 - L * 6; }
    else { d.r = 28 + rand() * 40; d.h = 185 + rand() * 250; d.w = 0.9 + rand() * 0.5; }
    d.delayL = rand() * 2.0; d.delayG = (d.type === 0 ? (d.r / 450) * 0.7 : rand() * 0.7) + rand() * 0.5;
    d.bd = new V3(rand() - 0.5, rand() * 0.8 + 0.1, rand() - 0.2).normalize(); d.bD = 60 + rand() * 145;
    d.E = new V3(); d.C = new V3(); d.emitted = false; d.prev = new V3(); d.q = new THREE.Quaternion(); d.vis = false; d.s = 1.28 + rand() * 0.88;
    c.copy(cJade).lerp(cGold, rand() < 0.58 ? rand() * 0.35 : 0.65 + rand() * 0.35); d.col = c.clone();
    SW.push(d); swordsMesh.setColorAt(i, c); swordsMesh.setMatrixAt(i, ZERO_M);
  }
}
const TL = { launch: 10.35, gather: 15.6, restoreS: 21.2, restoreE: 26.5 };
const F_ = new V3(), P_ = new V3(), C2_ = new V3(), T_ = new V3(), tq = new THREE.Quaternion(), tm = new THREE.Matrix4(), ts = new V3(), tv = new V3(), tc = new THREE.Color(), UPY = new V3(0, 1, 0);
const bBaseL = new V3(), bTipL = new V3();
function formation(d, s, out) {
  const ang = d.a0 + d.w * s;
  if (d.type === 0) out.set(Math.cos(ang) * d.r, d.h + Math.sin(ang * 2 + d.ph) * 6, Math.sin(ang) * d.r);
  else if (d.type === 1) out.set(Math.cos(ang) * d.r, 134 + Math.sin(ang) * d.r, d.dz);
  else out.set(Math.cos(ang) * d.r, d.h + s * 14, Math.sin(ang) * d.r);
  return out;
}
const bez = (a, b, c, u, out) => out.set((1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * b.x + u * u * c.x, (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * b.y + u * u * c.y, (1 - u) * (1 - u) * a.z + 2 * (1 - u) * u * b.z + u * u * c.z);
function updateSwords(st) {
  bBaseL.copy(G.bladeBaseW).divideScalar(K); bTipL.copy(G.bladeTipW).divideScalar(K);
  const s = st - TL.launch; let any = false;
  for (let i = 0; i < SWORD_N; i++) {
    const d = SW[i];
    const G0 = TL.gather - TL.launch + d.delayG;
    if (st < 0 || s < d.delayL || s > G0 + 1.3) { if (d.vis) { swordsMesh.setMatrixAt(i, ZERO_M); d.vis = false; } if (st < 0) d.emitted = false; continue; }
    formation(d, s, F_);
    let fade = Math.min(1, (s - d.delayL) / 0.9);
    if (s < d.delayL + 1.7) {
      if (!d.emitted) { d.E.lerpVectors(bBaseL, bTipL, d.bf); d.C.copy(d.E).addScaledVector(d.bd, d.bD); d.prev.copy(d.E); d.emitted = true; d.q.setFromUnitVectors(UPY, d.bd); }
      bez(d.E, d.C, F_, easeOut((s - d.delayL) / 1.7), P_);
    } else if (s < G0) P_.copy(F_);
    else {
      const u = easeIn(clamp((s - G0) / 1.3, 0, 1));
      T_.lerpVectors(bBaseL, bTipL, d.bf); C2_.copy(F_).lerp(T_, 0.5).addScaledVector(d.bd, 90);
      bez(F_, C2_, T_, u, P_); fade *= 1 - 0.7 * u;
    }
    tv.subVectors(P_, d.prev);
    if (tv.lengthSq() > 1e-6) { tq.setFromUnitVectors(UPY, tv.normalize()); d.q.slerp(tq, 0.35); }
    d.prev.copy(P_);
    const sc = d.s * Math.min(1, (s - d.delayL) * 4);
    ts.set(sc, sc, sc); tm.compose(P_, d.q, ts); swordsMesh.setMatrixAt(i, tm); d.vis = true; any = true;
    swordsMesh.setColorAt(i, tc.copy(d.col).multiplyScalar(fade * fade));
  }
  swordsMesh.instanceMatrix.needsUpdate = true;
  if (swordsMesh.instanceColor) swordsMesh.instanceColor.needsUpdate = true;
  swordsMesh.visible = any;
}

/* ---------------- 碎石（自石像表面剥落） ---------------- */
const NSH = Math.round(700 * Q);
const shardData = G.sampleShards(NSH, rand);
const shardMesh = new THREE.InstancedMesh(rockGeo(0, 0.3, 1, 0.7, 1, 3), new THREE.MeshStandardMaterial({ color: 0x7a8482, roughness: 0.95, flatShading: true, emissive: 0x3a2808, emissiveIntensity: 0.15 }), NSH);
shardMesh.frustumCulled = false; scene.add(shardMesh);
for (const s of shardData) { s.v = s.n.clone().multiplyScalar((35 + rand() * 55) * K).add(new V3((rand() - 0.5) * 40 * K, rand() * 28 * K, (rand() - 0.5) * 40 * K)); s.size = (1.0 + rand() * 2.2) * K; s.spin = new V3(rand(), rand(), rand()).normalize(); s.sp = (rand() - 0.5) * 6; s.ph = rand() * TAU; }
const shardU = { uFly: { value: 0 }, uVis: { value: 0 } };
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new V3(), _s = new V3();
function updateShards() {
  const rev = S.uReveal.value, fly = 1 - Math.exp(-shardU.uFly.value * 0.55), vis = shardU.uVis.value;
  for (let i = 0; i < shardData.length; i++) {
    const s = shardData[i];
    const amt = ss(s.trig, s.trig + 0.3, rev) * vis;
    if (amt <= 0.001) { _m4.makeScale(0, 0, 0); shardMesh.setMatrixAt(i, _m4); continue; }
    _p.copy(s.p).addScaledVector(s.v, fly * amt);
    _p.x += Math.sin(S.uTime.value * 0.4 + s.ph) * 6 * amt * fly; _p.y += Math.cos(S.uTime.value * 0.33 + s.ph) * 6 * amt * fly - fly * fly * 12 * amt;
    _q.setFromAxisAngle(s.spin, amt * (s.sp + S.uTime.value * 0.5));
    _s.setScalar(s.size * Math.min(1, amt * 3));
    _m4.compose(_p, _q, _s); shardMesh.setMatrixAt(i, _m4);
  }
  shardMesh.instanceMatrix.needsUpdate = true;
}
updateShards();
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
for (let i = 0; i < 34 * (isMobile ? 0.6 : 1); i++) { const a = rand() * TAU, r = 230 + rand() * 260; cloud(Math.sin(a) * r, 2 + rand() * 25, Math.cos(a) * r, 90 + rand() * 120, 0.16 + rand() * 0.16, rand()); }
for (let i = 0; i < 40 * (isMobile ? 0.6 : 1); i++) { const a = rand() * TAU, r = 1500 + rand() * 2200; cloud(Math.sin(a) * r, 60 + rand() * 380, Math.cos(a) * r, 300 + rand() * 520, 0.18 + rand() * 0.2, rand() * 0.5); }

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
rune.visible = false;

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
  uniforms: { ...spU, uTime: S.uTime, uOrb: { value: G.orbWorld } },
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
spirits.frustumCulled = false; spirits.visible = false;

// 渺小凡人剪影（尺度参照）
const NPPL = 14;
const pGeo = new THREE.InstancedBufferGeometry(); pGeo.copy(new THREE.PlaneGeometry(1, 2));
{ const a = new Float32Array(NPPL * 4); for (let i = 0; i < NPPL; i++) { const an = (rand() - 0.5) * 2.4 + (i % 3 === 0 ? Math.PI : 0), r = 260 + rand() * 300; a.set([Math.sin(an) * r, 0, Math.cos(an) * r, 2.0 + rand() * 0.5], i * 4); } pGeo.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 4)); pGeo.instanceCount = NPPL; }
const people = new THREE.Mesh(pGeo, new THREE.ShaderMaterial({
  vertexShader: `attribute vec4 aP; varying vec2 vUv; void main(){ vUv=uv; vec4 mv=viewMatrix*vec4(aP.xyz,1.0); mv.xy+=vec2((uv.x-0.5)*aP.w*1.2,uv.y*aP.w*2.2); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying vec2 vUv; ${figFrag} void main(){ float d=fig(vUv); if(d>0.0) discard; gl_FragColor=vec4(0.05,0.045,0.05,1.0); }`,
}));
people.frustumCulled = false; scene.add(people);

/* ---------------- 粒子 ---------------- */
function pointsGeo(n, fill) { const g = new THREE.BufferGeometry(); const p = new Float32Array(n * 3), r = new Float32Array(n * 4); for (let i = 0; i < n; i++) fill(p, r, i); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aR', new THREE.BufferAttribute(r, 4)); return g; }
const dustU = { uA: { value: 0.5 } };
const dust = new THREE.Points(pointsGeo(Math.round(2200 * Q), (p, r, i) => { const a = rand() * TAU, rr = 60 + rand() * 700; p.set([Math.sin(a) * rr, rand() * 600, Math.cos(a) * rr], i * 3); r.set([rand(), rand(), rand(), rand()], i * 4); }), new THREE.ShaderMaterial({
  uniforms: { ...dustU, uTime: S.uTime, uGlow: S.uGlow, uPR: { value: renderer.getPixelRatio() } },
  vertexShader: `attribute vec4 aR; uniform float uTime,uGlow,uPR; varying float vA; varying vec3 vC;
    void main(){ vec3 p=position; float t=uTime*(0.4+aR.x*0.8);
      p.y=mod(p.y+t*(5.0+aR.y*9.0)*(1.0+uGlow*1.5),600.0);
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
rain.frustumCulled = false;

/* ---------------- 镜头 ---------------- */
const cam = { yaw: 0, h: 10, dist: 560, yawT: 0, hT: 10, distT: 560, lastInput: -99, shake: 0, ty: 205 };
const H_MIN = 3, H_MAX = 520, D_MIN = 260, D_MAX = 1400;
function fitView() {
  const a = innerWidth / innerHeight;
  camera.aspect = a;
  camera.fov = a < 1 ? clamp(2 * Math.atan(Math.tan(27 * Math.PI / 180) / a * 0.62) * 180 / Math.PI, 52, 78) : 52;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
}
fitView(); addEventListener('resize', fitView);
const tmpV = new V3(), haloC = new V3();
function applyCamera(dt, t) {
  if (!CAPTURE && t - cam.lastInput > 8) cam.yawT += dt * 0.035;
  const k = 1 - Math.exp(-dt * 4);
  cam.yaw += (cam.yawT - cam.yaw) * k; cam.h += (cam.hT - cam.h) * k; cam.dist += (cam.distT - cam.dist) * k;
  const ty = cam.tyO != null ? cam.tyO : cam.ty + (560 - cam.dist) * 0.12;
  camera.position.set(Math.sin(cam.yaw) * cam.dist, cam.h, Math.cos(cam.yaw) * cam.dist);
  if (cam.shake > 0) { camera.position.x += (Math.random() - 0.5) * cam.shake * 3; camera.position.y += (Math.random() - 0.5) * cam.shake * 3; }
  camera.lookAt(0, ty, 0);
  sky.position.copy(camera.position);
  // 光晕：始终在神女身后、面向镜头
  haloC.copy(G.headWorld); haloC.y -= 26;
  tmpV.copy(camera.position).sub(haloC).setY(0).normalize();
  halo.position.copy(haloC).addScaledVector(tmpV, -40);
  halo.quaternion.copy(camera.quaternion);
}

/* ---------------- 音频 ---------------- */
const audio = { ctx: null, master: null, voices: {}, started: false };
const VOICE = { v1: 'audio/v1.mp3', v2: 'audio/v2.mp3', v3: 'audio/v3.mp3', v4: 'audio/v4.mp3', v5: 'audio/v5.mp3' };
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
  if (type === 'slash') { noise(3200, 0.8, 0.35, 0.01, 0.35, 'bandpass'); tone(900, 0.05, 0.005, 0.4, 'sawtooth', 200); }
  if (type === 'shimmer') { for (let i = 0; i < 6; i++) tone(1400 + Math.random() * 2200, 0.025, 0.01 + i * 0.03, 1.2); }
  if (type === 'whoosh') { noise(700, 0.5, 0.35, 0.6, 0.9, 'bandpass'); }
  if (type === 'ping') { tone(1174.66, 0.05, 0.005, 1.4); tone(1760, 0.025, 0.005, 1.0); }
}

/* ---------------- 觉醒时间轴 ---------------- */
let seqT = -1; const SEQ_LEN = 28;
let flash = 0; const pulses = [-1, -1, -1, -1]; const pulse = i => { pulses[i] = 0.01; };
const EVENTS = [
  [0.0,   () => { sfx('rumble'); sfx('crack'); playVoice('v1'); }],            // 魂兮归来……返故庭……
  [1.2,   () => sfx('crack', 0.9)],
  [2.4,   () => { sfx('boom'); flash = Math.max(flash, 0.5); spawnAirRing(1, 260, 2.4, 0.7); spawnAirRing(32, 165, 2.0, 0.65); }],
  [4.5,   () => { sfx('chime'); playVoice('v2'); }],                           // 魂兮归来……与吾征戍……
  [5.8,   () => sfx('whoosh')],
  [6.6,   () => { sfx('boom', 0.55); pulse(0); spawnAirRing(1, 520, 3.2, 1.2); spawnAirRing(115, 520, 2.6); spawnShell(600, 2.8); }],
  [7.4,   () => { sfx('boom', 0.38); pulse(1); spawnAirRing(1, 560, 3.2, 1.0); spawnAirRing(148, 600, 2.8, 0.8); }],
  [8.2,   () => { sfx('boom', 0.32); pulse(2); spawnAirRing(1, 600, 3.2, 0.85); spawnAirRing(72, 480, 2.6, 0.7); spawnShell(700, 3.0, 0.68); }],
  [9.2,   () => { sfx('whoosh', 0.8); playVoice('v3'); }],                     // 神剑既出，荡尽妖氛！
  [10.15, () => sfx('slash')],
  [10.35, () => { spawnCrescent(); sfx('shimmer'); flash = Math.max(flash, 0.25); }],
  [11.2,  () => sfx('shimmer', 0.8)],
  [15.4,  () => { sfx('whoosh', 1.2); playVoice('v4'); }],                     // 万剑归宗，护佑一方！
  [17.9,  () => { sfx('boom', 0.95); sfx('chime'); pulse(3); flash = 1.1; spawnAirRing(1, 700, 3.4, 1.6); spawnAirRing(172, 700, 2.8, 0.95); spawnShell(780, 3.0, 0.55); }],
  [21.2,  () => { sfx('rumble', 0.8); playVoice('v5'); }],                     // 神躯化石……永镇山河……
  [26.2,  () => sfx('chime', 0.5)],
];
let evIdx = 0;
function startSequence() { if (seqT >= 0) return false; seqT = 0; evIdx = 0; trailInit = false; for (const d of SW) { d.emitted = false; } return true; }
function updateSequence(dt) {
  const t = seqT, on = t >= 0;
  const crack = on ? ss(0, 2.6, t) * (1 - ss(TL.restoreE - 1.0, TL.restoreE + 1.2, t)) : 0;
  const reveal = on ? (t < TL.restoreS ? lin(2.4, 5.4, t) : 1 - lin(TL.restoreS, TL.restoreE - 0.4, t)) : 0;
  const glow = on ? ss(3.5, 6.0, t) * (1 - ss(20.8, TL.restoreE, t)) : 0;
  const haloV = on ? ss(4.5, 6.8, t) * (1 - ss(19.2, 21.8, t)) : 0;
  const wind = glow * (1 + 0.5 * (on ? ss(10, 11, t) * (1 - ss(18, 20, t)) : 0));
  const shake = on ? (ss(0, 2.6, t) * 0.3 * (t < 2.6 ? 1 : 0) + Math.exp(-Math.pow((t - 2.6) / 0.4, 2)) * 1.8 + Math.exp(-Math.pow((t - 6.8) / 0.4, 2)) * 0.9 + Math.exp(-Math.pow((t - 10.4) / 0.3, 2)) * 1.2 + Math.exp(-Math.pow((t - 18.0) / 0.45, 2)) * 2.0 + (t > 21.2 && t < 25.7 ? 0.25 : 0)) : 0;
  if (on) {
    while (evIdx < EVENTS.length && EVENTS[evIdx][0] <= t) { EVENTS[evIdx][1](); evIdx++; }
    shardU.uFly.value = Math.max(0, t - 2.4);
    shardU.uVis.value = (1 - ss(6.8, 9.0, t)) + ss(TL.restoreS - 0.3, TL.restoreS + 1.2, t);
  }
  S.uReveal.value = reveal; S.uCrack.value = crack; S.uGlow.value = glow; S.uWind.value = wind;
  G.update(t, simT, glow);
  orb.position.copy(G.orbWorld); divine.position.copy(G.orbWorld);
  orb.material.uniforms.uI.value = 0.06 + glow * 0.6;
  uPillar.value = on ? ss(5.8, 6.8, t) * (1 - ss(18.5, 20.5, t)) : 0;
  uTrail.value = on ? ss(8.5, 9.0, t) * (1 - ss(19.5, 20.5, t)) : 0;
  if (on) { updateTrail(); updateSwords(t); } else if (swordsMesh.visible) updateSwords(-1);
  haloU.uSpin.value += dt * 0.015;
  haloU.uScale.value = 0.4 + 0.6 * haloV; haloU.uAlpha.value = 0.28 + 0.72 * haloV;
  haloU.uShake.value = on ? ss(10, 11, t) * (1 - ss(19, 21, t)) : 0;
  cam.shake = shake * 2.2;
  for (let i = 0; i < 4; i++) if (pulses[i] > 0) { pulses[i] += dt * 0.55; if (pulses[i] > 2) pulses[i] = -1; }
  haloU.uPulse.value.set(...pulses);
  flash = Math.max(0, flash - dt * 2.0); S.uFlash.value = flash;
  divine.intensity = glow * 900 + flash * 1500;
  groundMat.emissiveIntensity = 0.25 + glow * 0.35 + flash * 0.5;
  sun.intensity = 2.2 + flash * 2;
  bloom.strength = 0.35 + glow * 0.18 + flash * 0.5;
  dustU.uA.value = 0.45 + glow * 0.3;
  updateFx();
  if (audio.wind) { audio.wind.gain.value = 0.04 + wind * 0.05; audio.windF.frequency.value = 380 + wind * 300; }
  if (on) { seqT += dt; if (seqT > SEQ_LEN) { seqT = -1; shardU.uFly.value = 0; shardU.uVis.value = 0; } }
}

/* ---------------- 交互 ---------------- */
const raycaster = new THREE.Raycaster(); const ndc = new THREE.Vector2();
const tapEl = document.getElementById('tap');
function tapFx(x, y) { tapEl.style.left = x + 'px'; tapEl.style.top = y + 'px'; tapEl.animate([{ opacity: 0.95, transform: 'scale(0.3)' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 750, easing: 'cubic-bezier(.2,.7,.3,1)' }); }
function hitGoddess(cx, cy) {
  ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.intersectObjects(G.meshes, false).length > 0;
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
  if (drag && drag.moved < 10) { tapFx(e.clientX, e.clientY); if (hitGoddess(e.clientX, e.clientY)) startSequence(); else tapWorld(e.clientX, e.clientY); }
  if (pts.size === 0) drag = null;
};
el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
el.addEventListener('wheel', e => { cam.distT = clamp(cam.distT * (1 + e.deltaY * 0.0008), D_MIN, D_MAX); cam.lastInput = simT; }, { passive: true });


const groundPlane = new THREE.Plane(new V3(0, 1, 0), 0), hitP = new V3();
function tapWorld(cx, cy) {
  sfx('ping');
  ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera);
  let ok = raycaster.ray.intersectPlane(groundPlane, hitP) && hitP.length() < 2600;
  if (!ok) { hitP.copy(camera.position).setY(0).normalize().multiplyScalar(-260 - Math.random() * 400); hitP.x += (Math.random() - 0.5) * 600; }
  spawnSkySword(hitP.clone().divideScalar(K));
}
window.__tapWorld = (x, z) => spawnSkySword(new V3(x, 0, z).divideScalar(K));

/* ---------------- 主循环 ---------------- */
let simT = 0;
function step(dt) {
  simT += dt; S.uTime.value = simT;
  S.uHover.value += (hoverTarget - S.uHover.value) * Math.min(1, dt * 6);
  updateSequence(dt);
  updateShards();
  for (const g of islands) { const u = g.userData; g.position.y = u.y0 + Math.sin(simT * u.sp + u.ph) * 8; g.rotation.y += dt * 0.01; }
  for (const c of clouds) { const u = c.userData; c.position.x = u.x0 + Math.sin(simT * u.sp + u.ph) * 15; }
  applyCamera(dt, simT);
  composer.render();
}
if (DEBUG_T !== null) { startSequence(); for (let t = 0; t < DEBUG_T; t += 1 / 30) { simT += 1 / 30; S.uTime.value = simT; updateSequence(1 / 30); } }
window.__advance = dt => step(dt);
window.__setCam = (yaw = 0, h = 8, dist = 290, ty = null) => { cam.tyO = ty; cam.yaw = cam.yawT = yaw; cam.h = cam.hT = h; cam.dist = cam.distT = dist; };
window.__click = () => startSequence();
window.__tap = (u, v) => tapFx(u * innerWidth, v * innerHeight);
const veil = document.getElementById('veil');
let last = performance.now();
function loop(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; step(dt); requestAnimationFrame(loop); }
if (CAPTURE) { veil.style.display = 'none'; step(1 / 30); window.__ready = true; }
else { step(0.016); requestAnimationFrame(() => { veil.style.opacity = 0; }); requestAnimationFrame(loop); }
document.addEventListener('visibilitychange', () => { if (audio.ctx) document.hidden ? audio.ctx.suspend() : audio.ctx.resume(); });
