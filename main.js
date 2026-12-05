import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =========================================================
   基础设置
   ========================================================= */
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const DEBUG_POSE = params.get('pose');
const DEBUG_T = params.has('t') ? parseFloat(params.get('t')) : null;
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const Q = isMobile ? 0.5 : 1;
if (CAPTURE) document.body.classList.add('capture');

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lin = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
const ss = (a, b, x) => { const t = lin(a, b, x); return t * t * (3 - 2 * t); };
const easeIO = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeIn = t => t * t * t;
const lerp = (a, b, t) => a + (b - a) * t;
let seed = 1234567;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

const renderer = new THREE.WebGLRenderer({ antialias: !isMobile, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const FOG_BASE = new THREE.Color(0.25, 0.17, 0.24);
const FOG_DIVINE = new THREE.Color(0.3, 0.2, 0.19);
scene.fog = new THREE.FogExp2(FOG_BASE.clone(), 0.00055);

const portrait = innerWidth / innerHeight < 0.8;
const camera = new THREE.PerspectiveCamera(portrait ? 68 : 55, innerWidth / innerHeight, 1, 20000);
camera.position.set(40, 6, portrait ? 250 : 178);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 98, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.rotateSpeed = 0.55;
controls.zoomSpeed = 0.8;
controls.minDistance = 55;
controls.maxDistance = 950;
controls.maxPolarAngle = 2.15;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.35;
controls.enabled = !CAPTURE;

/* 共享 uniforms */
const U = {
  uTime: { value: 0 }, uCrack: { value: 0 }, uReveal: { value: 0 }, uDivine: { value: 0 }, uFlash: { value: 0 }, uHover: { value: 0 },
  uSunDir: { value: new V3(-0.55, 0.62, 0.6).normalize() },
  uSunCol: { value: new V3(1.0, 0.76, 0.56) },
  uSkyCol: { value: new V3(0.21, 0.24, 0.42) },
  uGroundCol: { value: new V3(0.17, 0.13, 0.13) },
  uRimCol: { value: new V3(1.0, 0.66, 0.42) },
  uFogCol: { value: new V3(FOG_BASE.r, FOG_BASE.g, FOG_BASE.b) },
  uFogDensity: { value: 0.00055 },
};

/* =========================================================
   GLSL 公共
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
   神像材质（石 / 裂纹 / 真身）
   ========================================================= */
const STATUE_VS = /* glsl */`
attribute float aSway;
uniform float uTime, uSway;
varying vec3 vWP; varying vec3 vN;
void main(){
  vec4 wp = modelMatrix*vec4(position,1.0);
  if(uSway>0.5){
    float s=aSway;
    wp.x += sin(uTime*0.8+s*5.0+wp.y*0.02)*s*7.0;
    wp.z += cos(uTime*0.62+s*4.0)*s*6.0;
    wp.y += sin(uTime*0.9+s*6.0)*s*2.0;
  }
  vWP = wp.xyz;
  vN = normalize(transpose(inverse(mat3(modelMatrix)))*normal);
  gl_Position = projectionMatrix*viewMatrix*wp;
}`;
const STATUE_FS = /* glsl */`
uniform float uTime,uCrack,uReveal,uDivine,uFlash,uBlade,uStoneOnly,uHover;
uniform vec3 uSunDir,uSunCol,uSkyCol,uGroundCol,uRimCol;
varying vec3 vWP; varying vec3 vN;
${NOISE}
${FOGF}
float revealField(vec3 p){
  float d=clamp(length(p-vec3(0.0,110.0,10.0))/130.0,0.0,1.0);
  float w=0.5+0.5*sin(p.x*0.13+p.y*0.07)*sin(p.y*0.11-p.z*0.17);
  return d*0.8+w*0.2;
}
void main(){
  vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N;
  vec3 V=normalize(cameraPosition-vWP);
  vec3 L=normalize(uSunDir);
  float ndl=max(dot(N,L),0.0);
  float hemi=N.y*0.5+0.5;
  float fres=pow(1.0-clamp(dot(N,V),0.0,1.0),3.0);
  float n1=fbm(vWP*0.045);
  float n2=snoise(vWP*0.35);
  vec3 stone=vec3(0.27,0.265,0.27)*(0.78+0.4*n1)+0.03*n2;
  float moss=smoothstep(0.45,0.95,N.y+n1*0.7);
  stone=mix(stone,vec3(0.20,0.26,0.17),moss*0.55);
  float streak=smoothstep(0.3,0.9,snoise(vec3(vWP.x*0.08,vWP.y*0.008,vWP.z*0.08)));
  stone*=1.0-streak*0.25;
  float ao=clamp(0.6+0.4*hemi+n1*0.15,0.0,1.0);
  vec3 lit=uSunCol*ndl*1.25+mix(uGroundCol,uSkyCol,hemi)*0.85;
  vec3 col=stone*lit*ao;
  float back=clamp(dot(-V,normalize(vec3(0.0,0.15,-1.0)))*0.5+0.5,0.0,1.0);
  col+=uRimCol*fres*(0.22+0.55*back);
  col+=vec3(1.0,0.72,0.38)*fres*uHover*0.9;

  float g=revealField(vWP)+snoise(vWP*0.09)*0.05;
  float thr=uReveal*1.2-0.1;
  float m=0.0, edge=0.0, crack=0.0;
  if(uStoneOnly<0.5){
    m=smoothstep(thr+0.006,thr-0.006,g);
    edge=smoothstep(thr+0.05,thr,g)*(1.0-m)*step(0.0001,uReveal)*step(uReveal,0.9999);
    if(uCrack>0.001 && m<0.999){
      float e=voronoiEdge(vWP*0.075+vec3(snoise(vWP*0.04))*0.5);
      float e2=voronoiEdge(vWP*0.22+3.1);
      float spread=smoothstep(uCrack*1.15,uCrack*1.15-0.12,g);
      float line=(1.0-smoothstep(0.0,0.05,e))+(1.0-smoothstep(0.0,0.035,e2))*0.55*smoothstep(0.4,1.0,uCrack);
      crack=clamp(line,0.0,1.0)*spread;
    }
  }
  col=mix(col,col*0.3,crack);
  vec3 gold=vec3(1.0,0.64,0.26);
  float pulse=0.75+0.25*sin(uTime*6.0+g*20.0);
  vec3 emiss=gold*crack*2.4*pulse*(1.0-m)+gold*edge*5.0+vec3(1.0,0.9,0.7)*edge*edge*4.0;

  vec3 dcol=vec3(0.0);
  if(m>0.001){
    vec3 base=vec3(0.95,0.78,0.5);
    vec3 dl=base*(uSunCol*ndl*0.8+mix(uGroundCol,uSkyCol,hemi)*0.3+vec3(0.05,0.035,0.02));
    float fl=snoise(vec3(vWP.x*0.05,vWP.y*0.05-uTime*0.35,vWP.z*0.05));
    float lines=pow(abs(sin(vWP.y*0.32+fl*4.0+uTime*1.2)),90.0);
    float lines2=pow(abs(sin((vWP.x+vWP.z)*0.25-fl*3.0-uTime*0.8)),120.0);
    float glowN=smoothstep(-0.2,0.8,snoise(vWP*0.03+vec3(0.0,-uTime*0.15,0.0)));
    dl+=gold*(lines*1.5+lines2*0.9)*(0.4+0.6*uDivine);
    dl+=gold*glowN*0.12*uDivine;
    dl+=vec3(1.0,0.8,0.5)*fres*(0.3+0.8*uDivine);
    if(uBlade>0.5){
      float along=sin(dot(vWP,vec3(0.09,0.12,0.09))-uTime*9.0)*0.5+0.5;
      dl=vec3(0.88,0.96,1.0)*(1.6+0.8*along)+vec3(0.45,0.8,1.0)*fres*1.5;
    }
    dcol=dl*(1.0+uFlash*1.2);
  }
  col=mix(col,dcol,m)+emiss;
  col=applyFog(col,vWP);
  gl_FragColor=vec4(col,1.0);
}`;
function statueMat({ blade = false, stoneOnly = false, sway = false } = {}) {
  const u = { ...U, uBlade: { value: blade ? 1 : 0 }, uStoneOnly: { value: stoneOnly ? 1 : 0 }, uSway: { value: sway ? 1 : 0 } };
  if (stoneOnly) { u.uCrack = { value: 0 }; u.uReveal = { value: 0 }; }
  return new THREE.ShaderMaterial({ uniforms: u, vertexShader: STATUE_VS, fragmentShader: STATUE_FS, side: THREE.DoubleSide });
}
const M_STONE = statueMat();
const M_SWAY = statueMat({ sway: true });
const M_BLADE = statueMat({ blade: true });
const M_PED = statueMat({ stoneOnly: true });

/* =========================================================
   几何工具
   ========================================================= */
function lathe(pts, segs = 64, phiStart = 0, phiLen = TAU) {
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs, phiStart, phiLen);
}
function foldify(g, topY, span, amp, zs = 0.85, freq = 13) {
  const pos = g.attributes.position, v = new V3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ang = Math.atan2(v.x, v.z);
    const k = clamp((topY - v.y) / span, 0, 1);
    const fold = (Math.sin(ang * freq) * 1.0 + Math.sin(ang * 7 + 1.3) * 0.6 + Math.sin(ang * 23 + 0.4) * 0.25) * k * k * amp;
    const r = Math.hypot(v.x, v.z) || 1e-4, nr = r + fold;
    pos.setXYZ(i, v.x * nr / r, v.y, v.z * nr / r * zs);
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

/* =========================================================
   神像
   ========================================================= */
const statue = new THREE.Group(); scene.add(statue);
const statueMeshes = [], sampleMeshes = [];
function mk(geo, mat, parent, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], sample = true, order = 'XYZ') {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p); m.rotation.order = order; m.rotation.set(...r); m.scale.set(...s);
  parent.add(m); statueMeshes.push(m); if (sample) sampleMeshes.push(m);
  return m;
}

// --- 底座 (八角台 + 莲台 + 台阶)
mk(new THREE.CylinderGeometry(62, 67, 6, 8), M_PED, statue, [0, 3, 0], [0, Math.PI / 8, 0], [1, 1, 1], false);
mk(new THREE.CylinderGeometry(55, 58, 8, 8), M_PED, statue, [0, 10, 0], [0, Math.PI / 8, 0], [1, 1, 1], false);
mk(new THREE.CylinderGeometry(47, 50, 6, 8), M_PED, statue, [0, 17, 0], [0, Math.PI / 8, 0], [1, 1, 1], false);
mk(new THREE.CylinderGeometry(35, 38, 4, 48), M_PED, statue, [0, 21.5, 0], [0, 0, 0], [1, 1, 1], false);
for (let layer = 0; layer < 2; layer++) {
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = (i + layer * 0.5) / n * TAU, R = layer ? 35 : 30;
    mk(new THREE.SphereGeometry(1, 14, 10), M_PED, statue, [Math.sin(a) * R, 23 - layer * 1.5, Math.cos(a) * R], [-0.55 + layer * 0.25, a, 0], [5.2, 2.2, 9.5], false, 'YXZ');
  }
}
for (let i = 0; i < 22; i++) {
  const h = (i + 1) * (20 / 22);
  mk(new THREE.BoxGeometry(30, h, 2.3), M_PED, statue, [0, h / 2, 100 - i * 2.3], [0, 0, 0], [1, 1, 1], false);
}

// --- 下袍 / 外衣 / 蔽膝
mk(foldify(lathe([[28.5, 20], [27, 22], [24, 32], [20.5, 45], [17.5, 58], [15, 72], [13.2, 84], [12.6, 90]], 120, Math.PI), 92, 72, 1.9), M_STONE, statue);
mk(foldify(lathe([[31, 21.5], [27, 33], [22.6, 46], [19, 60], [16.2, 74], [14.3, 86], [13.8, 91]], 120, 0.6, TAU - 1.2), 93, 72, 2.2, 0.86, 11), M_STONE, statue);
mk(new THREE.BoxGeometry(15, 44, 1.4, 1, 8, 1), M_STONE, statue, [0, 63, 16.0], [-0.17, 0, 0]);
mk(new THREE.BoxGeometry(11, 3, 1.6), M_STONE, statue, [0, 43, 19.8], [-0.17, 0, 0]);
// --- 躯干
mk(lathe([[12.6, 86], [13.4, 96], [15, 106], [16.6, 116], [16, 121], [12, 126], [6, 129.5], [4.5, 131]], 64, Math.PI), M_STONE, statue, [0, 0, 0], [0, 0, 0], [1.4, 1, 0.82]);
mk(new THREE.TorusGeometry(13.6, 1.9, 12, 64), M_STONE, statue, [0, 86, 0], [Math.PI / 2, 0, 0], [1.42, 0.86, 1]);
mk(new THREE.TorusGeometry(3.2, 1.0, 10, 24), M_STONE, statue, [0, 86, 12.6], [0, 0, 0]);
mk(new THREE.SphereGeometry(13, 40, 24), M_STONE, statue, [0, 110, 5.5], [0, 0, 0], [1.35, 1.0, 0.56]);
mk(new THREE.CylinderGeometry(4.5, 4.5, 1.2, 32), M_STONE, statue, [0, 110, 12.9], [Math.PI / 2, 0, 0]);
mk(new THREE.TorusGeometry(4.8, 0.6, 8, 32), M_STONE, statue, [0, 110, 13.0], [0, 0, 0]);
mk(new THREE.BoxGeometry(3.2, 34, 1.6), M_STONE, statue, [5.6, 107, 12.2], [0.05, 0, 0.42]);
mk(new THREE.BoxGeometry(3.2, 34, 1.6), M_STONE, statue, [-5.6, 107, 12.2], [0.05, 0, -0.42]);
mk(new THREE.TorusGeometry(7.6, 0.9, 8, 40), M_STONE, statue, [0, 126.5, 1.2], [Math.PI / 2 - 0.25, 0, 0], [1.25, 1, 1]);
mk(new THREE.CylinderGeometry(4.2, 5.2, 10, 24), M_STONE, statue, [0, 132, 0]);

// --- 头部
const head = new THREE.Group(); head.position.set(0, 135, 0); head.rotation.x = 0.12; statue.add(head);
mk(new THREE.SphereGeometry(8.5, 48, 32), M_STONE, head, [0, 8, 0.5], [0, 0, 0], [0.88, 1.12, 0.98]);
mk(new THREE.BoxGeometry(1.6, 3.6, 1.8), M_STONE, head, [0, 7.4, 8.4], [-0.32, 0, 0]);
mk(new THREE.BoxGeometry(3.4, 0.7, 1.2), M_STONE, head, [2.7, 10.7, 7.2], [0, 0.25, -0.12]);
mk(new THREE.BoxGeometry(3.4, 0.7, 1.2), M_STONE, head, [-2.7, 10.7, 7.2], [0, -0.25, 0.12]);
mk(new THREE.BoxGeometry(2.6, 0.55, 1.0), M_STONE, head, [0, 4.0, 7.75], [0, 0, 0]);
mk(new THREE.SphereGeometry(2.5, 16, 12), M_STONE, head, [7.4, 7.2, 0], [0, 0, 0], [0.35, 1.3, 0.6]);
mk(new THREE.SphereGeometry(2.5, 16, 12), M_STONE, head, [-7.4, 7.2, 0], [0, 0, 0], [0.35, 1.3, 0.6]);
mk(new THREE.SphereGeometry(9.2, 48, 32, 0, TAU, 0, Math.PI * 0.56), M_STONE, head, [0, 8.4, -0.6], [-0.55, 0, 0], [0.93, 1.12, 1.03]);
mk(new THREE.SphereGeometry(4.6, 24, 16), M_STONE, head, [0, 19, -3], [0, 0, 0], [1, 1.1, 1]);
mk(new THREE.TorusGeometry(6.4, 0.85, 10, 40), M_STONE, head, [0, 15.6, -0.8], [Math.PI / 2 + 0.25, 0, 0]);
for (let i = 0; i < 9; i++) {
  const a = -1.35 + i / 8 * 2.7, h = 5 + (1 - Math.abs(a) / 1.35) * 7;
  mk(new THREE.ConeGeometry(1.15, h, 6), M_STONE, head, [Math.sin(a) * 6.4, 16.2 + h / 2 - 0.5 * Math.abs(a), Math.cos(a) * 6.0 - 0.6], [0.2 * Math.cos(a), 0, -0.25 * Math.sin(a)]);
}
mk(new THREE.SphereGeometry(1.6, 16, 12), M_STONE, head, [0, 17.5, 5.6]);
mk(ribbonGeo([[0, 10, -8.5], [0, 2, -10.5], [0, -12, -13], [0, -30, -16], [0, -46, -17]], 15, 60, t => t * t * 0.4, t => 1 - t * 0.35), M_SWAY, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
// 眼睛（真身时发光）
const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.12, 0.12) });
for (const s of [1, -1]) {
  const e = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.75), eyeMat);
  e.position.set(2.8 * s, 9.5, 7.72); e.rotation.y = 0.28 * s; head.add(e);
  mk(ribbonGeo([[6.6 * s, 7, 1.5], [8.2 * s, -3, 3.5], [9.2 * s, -15, 5], [10.5 * s, -27, 4]], 3.2, 30, t => t * 0.3, t => 1 - t * 0.5), M_SWAY, head, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
}
{ const e = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.9), eyeMat); e.position.set(0, 12.6, 7.35); e.rotation.x = -0.25; head.add(e); }

// --- 手臂
function sleeveGeo() {
  // 宽袖：沿前臂、向下垂坠的袋状布
  const nu = 12, nv = 16, pos = [], sw = [], idx = [];
  for (const s of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const close = 1 - 0.9 * ss(0.82, 1.0, v);
      const x = s * (5.8 + 4.5 * Math.sin(v * Math.PI * 0.85) + 1.2 * Math.sin(u * 9 + v * 4)) * close;
      const y = 1 - u * 25 - v * v * 6 + Math.sin(v * 6 + u * 3) * 0.8;
      const z = -1.5 - v * 25 + Math.sin(u * Math.PI) * 2.0 * v;
      pos.push(x, y, z); sw.push(v * v * 0.45);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function buildArm(side) {
  const shoulder = new THREE.Group(); shoulder.position.set(24 * side, 121, 0); shoulder.rotation.order = 'YXZ'; statue.add(shoulder);
  // 披膊：圆顶 + 三层甲片
  mk(new THREE.SphereGeometry(8.6, 32, 16, 0, TAU, 0, Math.PI * 0.5), M_STONE, shoulder, [side * 1.0, 1.2, 0], [0, 0, side * -0.35], [1.05, 0.55, 1.1]);
  for (let k = 0; k < 3; k++) {
    const r = 8.6 + k * 1.3;
    mk(new THREE.CylinderGeometry(r, r + 2.6, 5.2, 28, 1, true, side > 0 ? -0.2 : Math.PI + 0.2 - (Math.PI + 0.4) + Math.PI, Math.PI + 0.4), M_STONE, shoulder, [side * (1.4 + k * 1.1), -2.2 - k * 4.2, 0], [0, 0, side * (-0.3 - k * 0.1)]);
  }
  mk(foldify(lathe([[7.8, -27], [7.4, -20], [6.8, -10], [6.6, -2]], 32, Math.PI), -2, 25, 0.6, 1, 7), M_STONE, shoulder, [0, 0, 0]);
  const elbow = new THREE.Group(); elbow.position.set(0, -28, 0); shoulder.add(elbow);
  mk(new THREE.CylinderGeometry(5.6, 4.6, 22, 20), M_STONE, elbow, [0, -12, 0]);
  for (const y of [-4, -12, -20]) mk(new THREE.TorusGeometry(5.3 - (-y) * 0.04, 0.7, 8, 24), M_STONE, elbow, [0, y, 0], [Math.PI / 2, 0, 0]);
  mk(sleeveGeo(), M_SWAY, elbow, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
  const wrist = new THREE.Group(); wrist.position.set(0, -25, 0); elbow.add(wrist);
  mk(new THREE.SphereGeometry(5.0, 24, 16), M_STONE, wrist, [0, -1.5, 0], [0, 0, 0], [1, 1.2, 1.15]);
  return { shoulder, elbow, wrist };
}
const armR = buildArm(-1); // 持剑手（神像右手）
const armL = buildArm(1);
armL.shoulder.rotation.set(-0.38, -0.45, 0.1);
armL.elbow.rotation.x = -1.8;
armL.wrist.rotation.x = -0.4;

// --- 神剑
const sword = new THREE.Group();
sword.position.set(0, -1.5, 0); sword.rotation.x = Math.PI / 2;
armR.wrist.add(sword);
mk(new THREE.CylinderGeometry(1.5, 1.5, 17, 12), M_STONE, sword, [0, 0, 0]);
mk(new THREE.SphereGeometry(2.6, 16, 12), M_STONE, sword, [0, -10, 0]);
mk(new THREE.ConeGeometry(1.4, 4, 8), M_STONE, sword, [0, -13.5, 0], [Math.PI, 0, 0]);
mk(new THREE.BoxGeometry(19, 2.8, 4.4), M_STONE, sword, [0, 9.6, 0]);
mk(new THREE.ConeGeometry(1.8, 6, 6), M_STONE, sword, [10.5, 11.5, 0], [0, 0, -0.5]);
mk(new THREE.ConeGeometry(1.8, 6, 6), M_STONE, sword, [-10.5, 11.5, 0], [0, 0, 0.5]);
mk(new THREE.SphereGeometry(2.2, 16, 12), M_BLADE, sword, [0, 9.6, 2.2]);
const blade = mk(lathe([[3.6, 11], [3.3, 40], [2.9, 72], [2.3, 86], [0.01, 98]], 4), M_BLADE, sword, [0, 0, 0], [0, 0, 0], [1, 1, 0.24]);
const BLADE_BASE = new V3(0, 12, 0), BLADE_TIP = new V3(0, 98, 0);

// --- 披帛飘带
mk(ribbonGeo([[20, 125, -6], [10, 114, -16], [-12, 104, -18], [-31, 96, -10], [-37, 80, 3], [-35, 60, 15], [-40, 40, 10], [-48, 24, -6], [-60, 12, -22]], 6.5, 160, t => Math.max(0, t - 0.25) * 1.2), M_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
mk(ribbonGeo([[-20, 125, -6], [-8, 112, -17], [13, 102, -18], [33, 92, -9], [39, 77, 5], [37, 57, 16], [43, 37, 9], [52, 22, -8], [65, 12, -25]], 6.5, 160, t => Math.max(0, t - 0.25) * 1.2), M_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
mk(ribbonGeo([[-37, 92, -12], [-44, 128, -24], [-30, 166, -30], [0, 180, -32], [30, 166, -30], [44, 128, -24], [37, 92, -12]], 5, 160, t => Math.sin(t * Math.PI) * 0.35), M_SWAY, statue, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);

/* 手臂姿态 */
const POSES = {
  rest:   { sx: -0.15, sy: 0.18, sz: -0.12, ex: -1.45, wx: 0.0 },
  raise:  { sx: -2.8,  sy: 0.35, sz: -0.25, ex: -0.3,  wx: 1.1 },
  slash:  { sx: -0.75, sy: 1.0,  sz: 0.25,  ex: -0.25, wx: 1.52 },
  point:  { sx: -2.25, sy: 0.05, sz: -0.12, ex: -0.1,  wx: 1.57 },
  gather: { sx: -3.0,  sy: 0.0,  sz: -0.05, ex: 0.0,   wx: 1.57 },
};
const POSE_KEYS = [[0, 'rest'], [8.8, 'rest'], [10.0, 'raise'], [10.5, 'slash'], [10.9, 'slash'], [12.0, 'point'], [15.0, 'point'], [15.9, 'gather'], [18.4, 'gather'], [20.2, 'rest']];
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
   环境：天空 / 云海 / 地面 / 群山 / 远古巨像 / 柱 / 浮岛
   ========================================================= */
const sky = new THREE.Mesh(new THREE.SphereGeometry(15000, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { uTime: U.uTime, uDivine: U.uDivine },
  vertexShader: `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0); gl_Position=p.xyww; }`,
  fragmentShader: `uniform float uTime,uDivine; varying vec3 vDir; ${NOISE}
  void main(){
    vec3 d=normalize(vDir); float h=d.y;
    vec3 top=vec3(0.015,0.02,0.07), mid=vec3(0.11,0.08,0.22), hor=vec3(0.62,0.34,0.30), low=vec3(0.25,0.17,0.24);
    vec3 col=mix(hor,mid,smoothstep(0.0,0.28,h));
    col=mix(col,top,smoothstep(0.28,0.85,h));
    col=mix(col,low,smoothstep(0.0,-0.05,h));
    vec3 gd=normalize(vec3(0.0,0.16,-1.0)); float g=max(dot(d,gd),0.0);
    col+=vec3(1.0,0.55,0.28)*pow(g,6.0)*0.55+vec3(1.0,0.78,0.5)*pow(g,60.0)*1.6;
    vec3 md=normalize(vec3(-0.62,0.42,-0.66)); float mm=dot(d,md);
    float moon=smoothstep(0.99935,0.9995,mm);
    float crater=0.85+0.15*snoise(d*180.0);
    col=mix(col,vec3(0.8,0.76,0.68)*crater,moon); col+=vec3(0.55,0.5,0.6)*pow(max(mm,0.0),300.0)*0.35;
    float n=fbm(d*2.6+vec3(0.0,0.0,uTime*0.004));
    col+=vec3(0.28,0.14,0.42)*smoothstep(0.0,0.8,n)*smoothstep(0.06,0.5,h)*0.55;
    col+=vec3(0.10,0.18,0.35)*smoothstep(0.2,0.9,fbm(d*5.0+3.0))*smoothstep(0.1,0.6,h)*0.4;
    vec3 sd=d*260.0; vec3 cell=floor(sd); vec3 hh=hash3(cell);
    float star=step(0.975,hh.x)*smoothstep(0.12,0.0,length(fract(sd)-0.5-(hh-0.5)*0.6));
    col+=vec3(0.9,0.92,1.0)*star*smoothstep(0.08,0.4,h)*(0.55+0.45*sin(uTime*2.0+hh.y*60.0))*1.4;
    col+=vec3(1.0,0.68,0.32)*uDivine*0.1*smoothstep(0.7,0.0,h)*(0.5+pow(g,3.0));
    gl_FragColor=vec4(col,1.0);
  }`,
}));
sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

const clouds = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000, 1, 1), new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uDivine: U.uDivine },
  vertexShader: `varying vec3 vWP; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vWP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime,uDivine; varying vec3 vWP; ${NOISE}
  void main(){
    vec2 p=vWP.xz*0.0016;
    float n=fbm(vec3(p+vec2(uTime*0.004,0.0),uTime*0.01));
    float n2=fbm(vec3(p*3.2-vec2(uTime*0.007,0.0),3.0));
    float c=smoothstep(-0.35,0.75,n*0.7+n2*0.45);
    vec3 dark=vec3(0.06,0.05,0.09), lit=vec3(0.5,0.32,0.32);
    vec3 col=mix(dark,lit,c);
    col+=vec3(1.0,0.6,0.3)*uDivine*0.25*c*exp(-length(vWP.xz)/1500.0);
    float d=length(vWP.xz-cameraPosition.xz);
    col=mix(col,vec3(0.25,0.17,0.24),clamp(1.0-exp(-d*0.00042),0.0,1.0));
    gl_FragColor=vec4(col,1.0);
  }`,
}));
clouds.rotation.x = -Math.PI / 2; clouds.position.y = -150; scene.add(clouds);

// 地面（含神波）
const groundWaves = Array.from({ length: 8 }, () => new THREE.Vector4());
const groundMat = new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uDivine: U.uDivine, uWaves: { value: groundWaves }, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSkyCol: U.uSkyCol, uFogCol: U.uFogCol, uFogDensity: U.uFogDensity },
  vertexShader: `varying vec3 vWP; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vWP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime,uDivine; uniform vec4 uWaves[8]; uniform vec3 uSunDir,uSunCol,uSkyCol; varying vec3 vWP; ${NOISE} ${FOGF}
  void main(){
    vec2 p=vWP.xz; float r=length(p); float a=atan(p.y,p.x);
    float edgeN=snoise(vec3(p*0.02,0.0))*14.0;
    if(r>428.0+edgeN) discard;
    float n1=fbm(vec3(p*0.03,1.0)); float n2=snoise(vec3(p*0.4,2.0));
    float ringW=9.0; float rr=r/ringW; float ri=floor(rr);
    float cnt=max(8.0,floor(ri*6.2832*ringW/12.0));
    float aa=(a/6.2832+0.5)*cnt+hash3(vec3(ri)).x*3.0;
    float gx=abs(fract(rr)-0.5), gy=abs(fract(aa)-0.5);
    float grout=max(smoothstep(0.45,0.5,gx),smoothstep(0.46,0.5,gy));
    float tint=0.88+0.22*hash3(vec3(ri,floor(aa),0.0)).x;
    vec3 base=vec3(0.31,0.29,0.30)*tint*(0.85+0.3*n1)+0.02*n2;
    base=mix(base,vec3(0.18,0.24,0.15),smoothstep(0.25,0.85,n1+0.3*n2)*0.5);
    base*=1.0-grout*0.55;
    float rings=smoothstep(1.2,0.0,abs(r-95.0))+smoothstep(0.8,0.0,abs(r-102.0))+smoothstep(1.5,0.0,abs(r-180.0))+smoothstep(1.0,0.0,abs(r-200.0));
    float ticks=step(0.6,fract(a/6.2832*120.0))*step(abs(r-98.5),3.0);
    float ca=a/6.2832*72.0; float rc=(r-184.0)/4.0;
    float runes=step(0.45,hash3(vec3(floor(ca),floor(rc),5.0)).x)*step(184.0,r)*step(r,196.0)*step(0.2,fract(ca))*step(0.18,fract(rc));
    float engr=clamp(rings+ticks+runes,0.0,1.0);
    base*=1.0-engr*0.45;
    vec3 col=base*(uSunCol*max(uSunDir.y,0.0)*1.15+uSkyCol*0.8);
    vec3 gold=vec3(1.0,0.64,0.26);
    col+=gold*uDivine*(exp(-r/110.0)*0.35+engr*1.0*(0.6+0.4*sin(uTime*2.0-r*0.05)));
    for(int i=0;i<8;i++){
      vec4 w=uWaves[i]; if(w.w<=0.0) continue;
      float d=length(p-w.xy)-w.z; float wid=3.0+w.z*0.035;
      float band=exp(-d*d/(wid*wid));
      float trail=d<0.0?exp(d/(wid*5.0))*0.3:0.0;
      col+=(gold*band*2.6+gold*trail+vec3(1.0,0.9,0.7)*band*band*1.6+gold*engr*(band+trail)*3.0)*w.w;
    }
    col=applyFog(col,vWP);
    gl_FragColor=vec4(col,1.0);
  }`,
});
const ground = new THREE.Mesh(new THREE.CircleGeometry(445, 160), groundMat);
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const envMat = new THREE.MeshStandardMaterial({ color: 0x6e6862, roughness: 0.95, flatShading: true });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x34313a, roughness: 1, flatShading: true, side: THREE.DoubleSide });
// 悬崖
const cliffGeo = new THREE.CylinderGeometry(432, 250, 300, 64, 10, true);
{ const pos = cliffGeo.attributes.position, v = new V3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const a = Math.atan2(v.x, v.z);
    const k = 1 + 0.06 * Math.sin(a * 17 + v.y * 0.05) + 0.05 * Math.sin(a * 41 - v.y * 0.11) + (v.y < 140 ? 0.04 * Math.sin(v.y * 0.3 + a * 9) : 0);
    pos.setXYZ(i, v.x * k, v.y, v.z * k); }
  cliffGeo.computeVertexNormals(); }
const cliff = new THREE.Mesh(cliffGeo, darkMat); cliff.position.y = -150.5; scene.add(cliff);
// 群山
for (let i = 0; i < 22; i++) {
  const a = i / 22 * TAU + rand() * 0.2, R = 1700 + rand() * 1700, h = 600 + rand() * 1100, r = 300 + rand() * 450;
  const g = new THREE.ConeGeometry(r, h, 9, 8); rockify(g, 0.18, 1.6);
  const m = new THREE.Mesh(g, darkMat); m.position.set(Math.sin(a) * R, -200 + h / 2, Math.cos(a) * R); m.rotation.y = rand() * TAU; scene.add(m);
}
// 远方巨像（剪影）
function farStatue(x, z, h, armUp, rotY) {
  const g = new THREE.Group(); const b = -150 - h * 0.12;
  const add = (geo, p, r = [0, 0, 0]) => { const m = new THREE.Mesh(geo, darkMat); m.position.set(...p); m.rotation.set(...r); g.add(m); };
  add(new THREE.CylinderGeometry(h * 0.11, h * 0.21, h * 0.55, 10), [0, b + h * 0.275, 0]);
  add(new THREE.CylinderGeometry(h * 0.12, h * 0.1, h * 0.25, 10), [0, b + h * 0.67, 0]);
  add(new THREE.BoxGeometry(h * 0.34, h * 0.06, h * 0.14), [0, b + h * 0.78, 0]);
  add(new THREE.SphereGeometry(h * 0.065, 12, 10), [0, b + h * 0.86, 0]);
  add(new THREE.CylinderGeometry(h * 0.035, h * 0.03, h * 0.32, 8), [h * 0.17, b + h * 0.66, 0], [0, 0, 0.12]);
  if (armUp) { add(new THREE.CylinderGeometry(h * 0.035, h * 0.03, h * 0.34, 8), [-h * 0.2, b + h * 0.94, 0], [0, 0, -0.35]); add(new THREE.CylinderGeometry(h * 0.008, h * 0.008, h * 0.7, 6), [-h * 0.26, b + h * 1.1, 0], [0, 0, 0.15]); }
  else add(new THREE.CylinderGeometry(h * 0.035, h * 0.03, h * 0.32, 8), [-h * 0.17, b + h * 0.66, 0], [0, 0, -0.12]);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(h * 0.13, h * 0.006, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.9, 0.45) }));
  halo.position.set(0, b + h * 0.86, -h * 0.05); g.add(halo);
  g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
}
farStatue(-1500, -1350, 760, false, 0.8);
farStatue(1750, -950, 620, true, -0.9);
farStatue(350, -2600, 1050, false, 0.1);
farStatue(-2300, 900, 700, true, 1.9);
// 远古巨柱
const pillarMat = new THREE.MeshStandardMaterial({ color: 0x8d867d, roughness: 0.92 });
for (let i = 0; i < 14; i++) {
  const a = i / 14 * TAU + 0.11, R = 345, h = 90 + rand() * 120, broken = rand() < 0.45;
  const g = new THREE.Group(); g.position.set(Math.sin(a) * R, 0, Math.cos(a) * R); scene.add(g);
  const add = (geo, p, r = [0, 0, 0]) => { const m = new THREE.Mesh(geo, pillarMat); m.position.set(...p); m.rotation.set(...r); g.add(m); return m; };
  add(new THREE.BoxGeometry(28, 7, 28), [0, 3.5, 0]);
  add(new THREE.CylinderGeometry(8.5, 10, h, 16, 1), [0, h / 2 + 7, 0]);
  if (!broken) { add(new THREE.BoxGeometry(24, 6, 24), [0, h + 10, 0]); add(new THREE.BoxGeometry(20, 3, 20), [0, h + 14.5, 0]); }
  else add(new THREE.CylinderGeometry(8.5, 8.5, 30, 16), [18 + rand() * 10, 8.5, rand() * 20 - 10], [rand(), rand(), Math.PI / 2]);
}
// 插在地上的远古巨剑
{
  const g = new THREE.Group();
  const bladeG = lathe([[7, 0], [6.6, 150], [5, 200], [0.1, 225]], 4);
  const b = new THREE.Mesh(bladeG, envMat); b.scale.set(1, 1, 0.24); g.add(b);
  const gd = new THREE.Mesh(new THREE.BoxGeometry(46, 7, 10), envMat); gd.position.y = 225; g.add(gd);
  const hl = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 40, 10), envMat); hl.position.y = 248; g.add(hl);
  g.rotation.set(Math.PI + 0.25, 0.6, 0.18); g.position.set(-250, 225 * Math.cos(0.25) - 40, -215); scene.add(g);
}
// 浮岛
const floaters = [];
for (let i = 0; i < 26; i++) {
  const r = 8 + rand() * 38;
  const g = rockify(new THREE.IcosahedronGeometry(r, 1), 0.22, 1.4, v => { v.y *= v.y > 0 ? 0.38 : 1.7; });
  const m = new THREE.Mesh(g, envMat);
  const a = rand() * TAU, R = 460 + rand() * 700;
  m.position.set(Math.sin(a) * R, 50 + rand() * 380, Math.cos(a) * R); m.rotation.y = rand() * TAU;
  m.userData = { y0: m.position.y, ph: rand() * TAU, sp: 0.2 + rand() * 0.3 };
  scene.add(m); floaters.push(m);
}
// 灯柱 + 朝圣者（尺度参照）
const lanternPos = [];
{
  const postGeo = new THREE.CylinderGeometry(0.12, 0.16, 3.4, 6); postGeo.translate(0, 1.7, 0);
  const posts = new THREE.InstancedMesh(postGeo, darkMat, 32); const mtx = new THREE.Matrix4();
  for (let i = 0; i < 32; i++) {
    const a = i / 32 * TAU, R = i % 2 ? 112 : 108;
    mtx.makeTranslation(Math.sin(a) * R, 0, Math.cos(a) * R); posts.setMatrixAt(i, mtx); lanternPos.push(Math.sin(a) * R, 3.6, Math.cos(a) * R);
  }
  scene.add(posts);
  const pilgrimMat = new THREE.MeshStandardMaterial({ color: 0x1c1820, roughness: 1 });
  const spots = [[-6, 0, 118, 1, 0], [5, 0, 121, 0.62, 0.3], [9, 0, 113, 1, -0.2], [-3, 13.6, 70.2, 1, 0], [30, 0, 140, 1, 0.5], [-24, 0, 132, 0.62, -0.4], [0.5, 0, 150, 1, 0]];
  for (const [x, y, z, k, ry] of spots) {
    const g = new THREE.Group();
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.35 * k, 8), pilgrimMat); robe.position.y = 0.67 * k; g.add(robe);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), pilgrimMat); hd.position.y = 1.35 * k + 0.12; g.add(hd);
    g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
  }
  lanternPos.push(-5.5, 1.2, 118.3, 0.8, 14.8, 70.5);
}

/* 光照（作用于环境标准材质） */
const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.78, 0.6), 1.6); sun.position.copy(U.uSunDir.value).multiplyScalar(1000); scene.add(sun);
const hemi = new THREE.HemisphereLight(new THREE.Color(0.38, 0.4, 0.62), new THREE.Color(0.2, 0.14, 0.14), 0.55); scene.add(hemi);
const godLight = new THREE.PointLight(new THREE.Color(1.0, 0.7, 0.35), 0, 900, 0); godLight.position.set(0, 120, 30); scene.add(godLight);

/* =========================================================
   粒子：金色余烬 / 灯火 / 尘埃
   ========================================================= */
const softPointFS = (color, mul) => `varying float vA; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(${color}*a*vA*${mul},1.0); }`;
const PR = { value: renderer.getPixelRatio() * innerHeight / 900 };
{
  const n = Math.floor(2600 * Q), pos = new Float32Array(n * 3), sd = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = rand() * TAU, r = 30 + Math.sqrt(rand()) * 420; pos.set([Math.sin(a) * r, rand() * 340, Math.cos(a) * r], i * 3); sd.set([rand(), rand(), rand()], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uDivine: U.uDivine, uPR: PR }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 aSeed; uniform float uTime,uDivine,uPR; varying float vA;
      void main(){ vec3 p=position; float H=340.0;
        float y=mod(p.y+uTime*(3.0+aSeed.x*7.0)*(1.0+uDivine*1.6),H);
        float sw=uDivine*0.4*sin(uTime*0.3+aSeed.z*6.28);
        float c=cos(sw), s=sin(sw);
        vec3 wp=vec3(p.x*c-p.z*s+sin(uTime*0.3+aSeed.z*10.0)*6.0,y,p.x*s+p.z*c+cos(uTime*0.27+aSeed.x*10.0)*6.0);
        vec4 mv=viewMatrix*vec4(wp,1.0); gl_Position=projectionMatrix*mv;
        float tw=0.5+0.5*sin(uTime*(1.0+aSeed.y*3.0)+aSeed.x*40.0);
        vA=tw*smoothstep(0.0,30.0,y)*smoothstep(H,H-60.0,y)*(0.4+uDivine*0.45);
        gl_PointSize=(1.6+aSeed.y*2.6)*(1.0+uDivine*0.4)*uPR*420.0/-mv.z; }`,
    fragmentShader: softPointFS('vec3(1.0,0.68,0.32)', '2.2'),
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
}
{
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lanternPos, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uPR: PR }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime,uPR; varying float vA; void main(){ vec4 mv=viewMatrix*modelMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; vA=0.8+0.2*sin(uTime*7.0+position.x*3.1); gl_PointSize=uPR*800.0/-mv.z; }`,
    fragmentShader: softPointFS('vec3(1.0,0.62,0.3)', '1.6'),
  });
  scene.add(new THREE.Points(g, m));
}

/* =========================================================
   石壳碎片（InstancedMesh） + 尘埃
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
  const d = clamp(Math.hypot(p.x, p.y - 110, p.z - 10) / 130, 0, 1);
  const w = 0.5 + 0.5 * Math.sin(p.x * 0.13 + p.y * 0.07) * Math.sin(p.y * 0.11 - p.z * 0.17);
  return d * 0.8 + w * 0.2;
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

const SHARD_N = Math.floor(1000 * Q);
const shardGeo = rockify(new THREE.IcosahedronGeometry(1, 0), 0.35, 2.2);
const shardMat = new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.95, flatShading: true, emissive: new THREE.Color(1.0, 0.55, 0.2), emissiveIntensity: 0 });
const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, SHARD_N);
shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); shardMesh.frustumCulled = false; scene.add(shardMesh);
const shards = [];
for (let i = 0; i < SHARD_N; i++) {
  const { p, n } = surf();
  const d = n.clone().multiplyScalar(1).add(new V3(rand() - 0.5, rand() * 0.6, rand() - 0.5)).normalize();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * TAU, rand() * TAU, rand() * TAU));
  const s = 1.2 + Math.pow(rand(), 2) * 4.5;
  shards.push({ o: p, d, g: revealFieldCPU(p), D: 18 + rand() * 60, w: (rand() - 0.5) * 0.25, ph: rand() * TAU, fall: rand() < 0.3,
    q, axis: new V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), spin: 0.5 + rand() * 2.5,
    sc: new V3(s * (0.6 + rand() * 0.8), s * (0.4 + rand() * 0.6), s * (0.6 + rand() * 0.8)), rel: false, rt: 0 });
}
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
for (let i = 0; i < SHARD_N; i++) shardMesh.setMatrixAt(i, ZERO_M);

const SHAT_S = 2.4, SHAT_E = 5.4;
const DUST_N = Math.floor(2600 * Q);
const dustU = { uDustT: { value: -1 }, uDur: { value: SHAT_E - SHAT_S }, uPR: PR };
{
  const pos = new Float32Array(DUST_N * 3), vel = new Float32Array(DUST_N * 3), gg = new Float32Array(DUST_N);
  for (let i = 0; i < DUST_N; i++) {
    const { p, n } = surf(); pos.set([p.x, p.y, p.z], i * 3);
    vel.set([n.x + (rand() - 0.5) * 0.8, n.y + rand() * 0.6, n.z + (rand() - 0.5) * 0.8], i * 3);
    gg[i] = (revealFieldCPU(p) + 0.1) / 1.2 + rand() * 0.05;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aV', new THREE.BufferAttribute(vel, 3)); g.setAttribute('aG', new THREE.BufferAttribute(gg, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: dustU, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 aV; attribute float aG; uniform float uDustT,uDur,uPR; varying float vA; varying float vH;
      void main(){ float t=uDustT-aG*uDur; float life=5.0;
        if(uDustT<0.0||t<0.0||t>life){ gl_Position=vec4(2.0,2.0,2.0,1.0); gl_PointSize=0.0; vA=0.0; return; }
        vec3 wp=position+aV*(1.0-exp(-t*1.4))*28.0+vec3(0.0,t*2.5,0.0);
        vec4 mv=viewMatrix*vec4(wp,1.0); gl_Position=projectionMatrix*mv;
        vA=smoothstep(0.0,0.25,t)*(1.0-t/life)*0.55; vH=exp(-t*2.0);
        gl_PointSize=(6.0+t*7.0)*uPR*300.0/-mv.z; }`,
    fragmentShader: `varying float vA; varying float vH; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d)*vA; vec3 c=mix(vec3(0.55,0.5,0.47),vec3(1.2,0.75,0.4),vH); gl_FragColor=vec4(c,a); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
}

/* =========================================================
   光环 / 光柱 / 神波 / 剑气
   ========================================================= */
const uHalo = { value: 0 }, uPillar = { value: 0 };
const additive = (uniforms, fs, vs = null, side = THREE.DoubleSide) => new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side,
  vertexShader: vs || `varying vec2 vUv; varying vec3 vWP; varying vec3 vN; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vWP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: fs,
});
const haloMesh = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), additive({ uTime: U.uTime, uHalo }, `uniform float uTime,uHalo; varying vec2 vUv; ${NOISE}
  float h1(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
  void main(){
    vec2 p=vUv*2.0-1.0; float r=length(p); float a=atan(p.y,p.x);
    float c=exp(-r*3.2)*0.25;
    c+=smoothstep(0.014,0.0,abs(r-0.34))*1.6+smoothstep(0.007,0.0,abs(r-0.385))*1.0;
    float a1=a+uTime*0.15; float ticks=step(0.55,fract(a1/6.2832*96.0));
    c+=ticks*smoothstep(0.022,0.0,abs(r-0.45))*0.9;
    c+=smoothstep(0.006,0.0,abs(r-0.54))+smoothstep(0.006,0.0,abs(r-0.70));
    float a2=a-uTime*0.08; float ra=(a2/6.2832+0.5)*40.0; float cell=floor(ra);
    float lx=fract(ra), ly=(r-0.56)/0.12;
    float glyph=step(0.48,h1(vec2(cell,floor(lx*3.0)+floor(ly*4.0)*3.0)))*step(0.15,fract(lx*3.0))*step(0.15,fract(ly*4.0));
    c+=glyph*step(0.56,r)*step(r,0.68)*step(0.12,lx)*step(lx,0.88)*0.85;
    float a3=a+uTime*0.05;
    c+=pow(max(0.0,sin(a3*18.0)),26.0)*smoothstep(1.0,0.45,r)*smoothstep(0.3,0.72,r)*0.7;
    c+=pow(max(0.0,sin(a3*7.0+1.0)),60.0)*smoothstep(1.0,0.3,r)*smoothstep(0.2,0.6,r)*0.5;
    c+=smoothstep(0.012,0.0,abs(r-0.9))*0.8*(0.7+0.3*sin(a*3.0+uTime));
    float pet=abs(sin(a*12.0+uTime*0.1)); c+=smoothstep(0.012,0.0,abs(r-(0.78+0.05*pet)))*0.6;
    c*=smoothstep(1.0,0.94,r);
    vec3 col=mix(vec3(1.0,0.6,0.22),vec3(1.0,0.95,0.82),clamp(c-0.6,0.0,1.0));
    gl_FragColor=vec4(col*c*uHalo*1.2,1.0);
  }`));
haloMesh.position.set(0, 143, -24); statue.add(haloMesh);
const haloBig = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), additive({ uTime: U.uTime, uHalo }, `uniform float uTime,uHalo; varying vec2 vUv;
  void main(){ vec2 p=vUv*2.0-1.0; float r=length(p); float a=atan(p.y,p.x);
    float c=exp(-r*4.0)*0.7+pow(max(0.0,sin(a*24.0+uTime*0.12)),40.0)*exp(-r*2.5)*0.6+pow(max(0.0,sin(a*9.0-uTime*0.07)),80.0)*exp(-r*1.6)*0.5;
    c*=smoothstep(1.0,0.6,r); gl_FragColor=vec4(vec3(1.0,0.62,0.28)*c*uHalo*0.25,1.0); }`));
haloBig.position.set(0, 143, -60); statue.add(haloBig);

const pillarFS = amp => `uniform float uTime,uAmp; varying vec2 vUv; varying vec3 vWP; varying vec3 vN; ${NOISE}
  void main(){ vec3 V=normalize(cameraPosition-vWP); float core=pow(abs(dot(normalize(vN),V)),1.6);
    float st=0.6+0.4*snoise(vec3(vUv.x*14.0,vUv.y*40.0-uTime*3.0,0.0));
    float fade=pow(1.0-vUv.y,2.5)*smoothstep(0.0,0.015,vUv.y);
    vec3 col=mix(vec3(1.0,0.62,0.28),vec3(1.0,0.95,0.85),core)*core*st*fade*uAmp*${amp};
    gl_FragColor=vec4(col,1.0); }`;
const pillar = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 4000, 32, 1, true), additive({ uTime: U.uTime, uAmp: uPillar }, pillarFS('0.75')));
pillar.position.set(0, 150 + 2000, -5); scene.add(pillar);
const pillar2 = new THREE.Mesh(new THREE.CylinderGeometry(45, 45, 4000, 32, 1, true), additive({ uTime: U.uTime, uAmp: uPillar }, pillarFS('0.3')));
pillar2.position.copy(pillar.position); scene.add(pillar2);

// 一次性特效池
const fxList = [];
const ringFS = `uniform float uAmp; varying vec2 vUv;
  void main(){ vec2 p=vUv*2.0-1.0; float r=length(p); if(r>1.0) discard;
    float band=exp(-pow((r-0.96)/0.022,2.0)); float tr=smoothstep(0.55,0.96,r)*step(r,0.96)*0.28;
    vec3 col=vec3(1.0,0.66,0.3)*(band*2.2+tr)+vec3(1.0,0.95,0.85)*band*band*1.4;
    gl_FragColor=vec4(col*uAmp,1.0); }`;
function spawnAirRing(y, maxR, dur, amp = 1) {
  const u = { uAmp: { value: 0 } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(u, ringFS)); m.rotation.x = -Math.PI / 2; m.position.y = y; scene.add(m);
  fxList.push({ t0: time, dur, m, upd: k => { const s = easeOut(k) * maxR + 5; m.scale.set(s, s, 1); u.uAmp.value = amp * (1 - k) * Math.min(1, k * 12); } });
}
function spawnShell(maxR, dur, amp = 1) {
  const u = { uAmp: { value: 0 }, uTime: U.uTime };
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), additive(u, `uniform float uAmp,uTime; varying vec3 vWP; varying vec3 vN; ${NOISE}
    void main(){ vec3 V=normalize(cameraPosition-vWP); float f=pow(1.0-abs(dot(normalize(vN),V)),2.5); float n=snoise(vWP*0.012+uTime*0.6)*0.5+0.5;
      gl_FragColor=vec4(vec3(1.0,0.72,0.38)*f*(0.5+0.9*n)*uAmp*1.8,1.0); }`));
  m.position.set(0, 110, 0); scene.add(m);
  fxList.push({ t0: time, dur, m, upd: k => { const s = easeOut(k) * maxR + 10; m.scale.setScalar(s); u.uAmp.value = amp * (1 - k) * (1 - k) * Math.min(1, k * 10); } });
}
function spawnCrescent() {
  const u = { uAmp: { value: 0 } };
  const g = new THREE.Group(); g.rotation.z = -0.6; g.position.set(0, 95, 20); scene.add(g);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(u, `uniform float uAmp; varying vec2 vUv;
    void main(){ vec2 p=vUv*2.0-1.0; float r=length(p); float a=atan(p.y,p.x)-1.5708;
      float tp=smoothstep(1.25,0.1,abs(a)); float w=0.11*tp+0.004;
      float band=exp(-pow((r-0.86)/w,2.0))*step(abs(a),1.3); float core=exp(-pow((r-0.88)/(w*0.35),2.0))*step(abs(a),1.3);
      vec3 col=vec3(1.0,0.66,0.3)*band*1.6*tp+vec3(0.85,0.95,1.0)*core*2.5*tp;
      gl_FragColor=vec4(col*uAmp,1.0); }`));
  m.rotation.x = Math.PI / 2; g.add(m);
  fxList.push({ t0: time, dur: 1.6, m: g, upd: k => { const e = easeOut(k); const s = 40 + e * 300; m.scale.set(s, s, 1); g.position.z = 20 + e * 190; g.position.y = 95 + e * 70; u.uAmp.value = (1 - k) * (1 - k) * Math.min(1, k * 15) * 0.9; } });
}
const groundWaveList = [];
function spawnGroundWave(x, z, speed, amp, life) { groundWaveList.push({ x, z, t0: time, speed, amp, life }); if (groundWaveList.length > 8) groundWaveList.shift(); }
function spawnSkySword(target) {
  const start = target.clone().add(new V3((rand() - 0.5) * 260, 280 + rand() * 140, (rand() - 0.5) * 180));
  const dir = target.clone().sub(start).normalize();
  const u = { uAmp: { value: 1 } };
  const g = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 95), additive(u, `uniform float uAmp; varying vec2 vUv;
    void main(){ float x=1.0-abs(vUv.x*2.0-1.0); float y=pow(vUv.y,1.8)*smoothstep(1.0,0.88,vUv.y);
      vec3 col=mix(vec3(1.0,0.65,0.28),vec3(0.85,0.96,1.0),x*vUv.y)*pow(x,2.2)*y*2.4;
      gl_FragColor=vec4(col*uAmp,1.0); }`));
  const beam2 = beam.clone(); beam2.rotation.y = Math.PI / 2;
  g.add(beam, beam2);
  g.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir);
  scene.add(g);
  // 目标点星芒光环
  const ru = { uAmp: { value: 0 } };
  const burst = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), additive(ru, ringFS));
  burst.position.copy(target); burst.lookAt(camera.position); scene.add(burst);
  fxList.push({ t0: time, dur: 1.15, m: g, upd: k => { const e = easeOut(Math.min(1, k * 1.35)); g.position.lerpVectors(start, target, e); u.uAmp.value = (1 - k) * Math.min(1, k * 10); } });
  fxList.push({ t0: time, dur: 1.4, m: burst, upd: k => { burst.lookAt(camera.position); const kk = clamp((k - 0.45) / 0.55, 0, 1); const s = 6 + easeOut(kk) * 95; burst.scale.set(s, s, 1); ru.uAmp.value = kk > 0 ? (1 - kk) * 1.1 : 0; } });
}

/* 剑痕拖尾 */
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
const trail = new THREE.Mesh(trailGeo, additive({ uTrail }, `uniform float uTrail; varying float vA; varying float vB; void main(){ vec3 c=mix(vec3(1.0,0.55,0.2),vec3(0.75,0.92,1.0),vA*vB); float edge=pow(vB,2.5); gl_FragColor=vec4(c*pow(vA,2.2)*edge*uTrail*0.9,1.0); }`,
  `attribute float aA; attribute float aB; varying float vA; varying float vB; void main(){ vA=aA; vB=aB; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`));
trail.frustumCulled = false; scene.add(trail);
let trailInit = false;

/* =========================================================
   万剑
   ========================================================= */
const SWORD_N = Math.floor(1100 * Q);
const miniSwordGeo = (() => {
  const parts = [];
  const withColor = (g, fn) => { const pos = g.attributes.position, c = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { const v = fn(pos.getY(i)); c.set([v, v, v], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); if (!g.index) g.setIndex([...Array(pos.count).keys()]); return g; };
  const bl = lathe([[0.55, 0], [0.48, 5.5], [0.01, 7.6]], 4); bl.scale(1, 1, 0.3); parts.push(withColor(bl, () => 1));
  const gd = new THREE.BoxGeometry(1.9, 0.32, 0.45); parts.push(withColor(gd, () => 1));
  const gp = new THREE.CylinderGeometry(0.16, 0.16, 1.6, 5); gp.translate(0, -0.95, 0); parts.push(withColor(gp, () => 0.8));
  for (const rot of [0, Math.PI / 2]) {
    const t = new THREE.PlaneGeometry(0.8, 11, 1, 4); t.translate(0, -5.5, 0); t.rotateY(rot); parts.push(withColor(t, y => Math.pow(1 + y / 11, 2) * 0.09));
  }
  for (const p of parts) { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) p.deleteAttribute(k); }
  return mergeGeometries(parts);
})();
const miniSwordMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(0.62, 0.52, 0.38), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const swordsMesh = new THREE.InstancedMesh(miniSwordGeo, miniSwordMat, SWORD_N);
swordsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); swordsMesh.frustumCulled = false; scene.add(swordsMesh);
const SW = [];
{
  const cA = new THREE.Color(0.75, 0.92, 1.0), cB = new THREE.Color(1.0, 0.72, 0.38), c = new THREE.Color();
  for (let i = 0; i < SWORD_N; i++) {
    const r0 = rand(); const d = { type: r0 < 0.6 ? 0 : r0 < 0.85 ? 1 : 2, a0: rand() * TAU, ph: rand() * TAU, bf: 0.25 + rand() * 0.75 };
    if (d.type === 0) { d.r = 70 + 380 * Math.sqrt(rand()); d.h = 105 + (d.r - 70) * 0.22 + rand() * 45; d.w = 0.5 * Math.sqrt(150 / d.r); }
    else if (d.type === 1) { const L = Math.floor(rand() * 3); d.r = 100 + L * 26 + rand() * 8; d.w = 0.32 * (L % 2 ? -1 : 1); d.dz = -40 - L * 6; }
    else { d.r = 26 + rand() * 40; d.h = 190 + rand() * 260; d.w = 0.9 + rand() * 0.5; }
    d.delayL = rand() * 2.0; d.delayG = (d.type === 0 ? (d.r / 450) * 0.7 : rand() * 0.7) + rand() * 0.5;
    d.bd = new V3(rand() - 0.5, rand() * 0.8 + 0.1, rand() - 0.2).normalize(); d.bD = 60 + rand() * 150;
    d.E = new V3(); d.C = new V3(); d.emitted = false; d.prev = new V3(); d.q = new THREE.Quaternion(); d.vis = false;
    d.s = 1.3 + rand() * 0.9;
    SW.push(d);
    c.copy(cA).lerp(cB, rand()); d.col = c.clone(); swordsMesh.setColorAt(i, c);
    swordsMesh.setMatrixAt(i, ZERO_M);
  }
}

/* =========================================================
   时间线
   ========================================================= */
const TL = { end: 27.5, launch: 10.35, gather: 15.6, restoreS: 21.0, restoreE: 26.0 };
let time = 0, seqActive = false, seqT = -1, evIdx = 0;
const shakes = [];
const shake = (amp, dur, sustain = false) => shakes.push({ t0: time, amp, dur, sustain });
const sfx = makeSfx();
const EVENTS = [
  [0.0, () => { shake(0.6, 2.6, true); sfx.rumble(2.8); sfx.crack(); }],
  [1.2, () => sfx.crack()],
  [2.4, () => { shake(2.4, 2.0); sfx.boom(); spawnGroundWave(0, 0, 140, 0.7, 2.5); spawnAirRing(30, 160, 2.0, 0.6); }],
  [4.6, () => sfx.chime()],
  [5.8, () => sfx.whoosh(2.0, 200, 1200)],
  [6.6, () => { shake(1.2, 1.4); sfx.boom(0.6); spawnGroundWave(0, 0, 230, 1.5, 3.5); spawnAirRing(112, 520, 2.6); spawnShell(600, 2.8); }],
  [7.4, () => { shake(0.9, 1.2); sfx.boom(0.4); spawnGroundWave(0, 0, 230, 1.2, 3.5); spawnAirRing(150, 600, 2.8, 0.8); }],
  [8.2, () => { shake(0.8, 1.2); sfx.boom(0.35); spawnGroundWave(0, 0, 230, 1.0, 3.5); spawnAirRing(70, 480, 2.6, 0.7); spawnShell(700, 3.0, 0.7); }],
  [9.2, () => sfx.whoosh(0.9, 300, 2400)],
  [10.15, () => { sfx.slash(); }],
  [10.35, () => { shake(1.8, 1.0); spawnCrescent(); sfx.shimmer(); }],
  [11.0, () => sfx.shimmer()],
  [15.6, () => { sfx.whoosh(2.3, 3000, 300); }],
  [17.9, () => { shake(2.8, 1.8); sfx.boom(1.0); sfx.chime(); spawnGroundWave(0, 0, 260, 2.0, 3.5); spawnAirRing(176, 700, 2.8, 1.0); spawnShell(800, 3.0, 0.55); }],
  [21.0, () => { sfx.rumble(4.5); shake(0.35, 4.5, true); }],
  [25.8, () => { sfx.chime(0.5); }],
];
function startSequence() {
  if (seqActive) return false;
  seqActive = true; seqT = 0; evIdx = 0; trailInit = false;
  for (const s of shards) s.rel = false;
  for (const d of SW) { d.emitted = false; d.vis = false; }
  return true;
}

const tmpV = new V3(), tmpV2 = new V3(), tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4(), tmpS = new V3(), tmpC = new THREE.Color();
const bladeBaseW = new V3(), bladeTipW = new V3();
const UPY = new V3(0, 1, 0);

function floorAt(x, z) { const r = Math.hypot(x, z); return r < 35 ? 23.5 : r < 47 ? 20 : r < 55 ? 14 : r < 62 ? 6 : 0; }
function updateShards(st) {
  const active = st >= SHAT_S - 0.1;
  const thr = U.uReveal.value * 1.2 - 0.1;
  const restoring = st >= TL.restoreS;
  let anyVis = false;
  for (let i = 0; i < SHARD_N; i++) {
    const s = shards[i];
    if (!active) { if (s.rel) { s.rel = false; } shardMesh.setMatrixAt(i, ZERO_M); continue; }
    if (!s.rel && !restoring && thr > s.g) { s.rel = true; s.rt = st; }
    if (!s.rel) { shardMesh.setMatrixAt(i, ZERO_M); continue; }
    const age = st - s.rt;
    const e1 = 1 - Math.exp(-1.6 * age);
    let x = s.o.x + s.d.x * s.D * e1, y = s.o.y + s.d.y * s.D * e1, z = s.o.z + s.d.z * s.D * e1;
    if (s.fall) { y -= 9 * age * age; const fl = floorAt(x, z) + s.sc.y * 0.5; if (y < fl) y = fl; }
    else { y += Math.sin(age * 0.7 + s.ph) * 4 * Math.min(age, 1) + age * 0.8; const ang = s.w * age * e1; const c = Math.cos(ang), sn = Math.sin(ang); const nx = x * c - z * sn; z = x * sn + z * c; x = nx; }
    let k = 0;
    if (restoring) k = ss(Math.min(s.g + 0.3, 1.1), s.g, thr);
    if (k >= 0.999) { shardMesh.setMatrixAt(i, ZERO_M); continue; }
    const e = easeIO(k);
    tmpV.set(x, y, z).lerp(s.o, e);
    const spinA = (s.fall && y <= floorAt(x, z) + s.sc.y * 0.5 + 0.01) ? Math.min(age, 1.2) * s.spin : age * s.spin;
    tmpQ.setFromAxisAngle(s.axis, spinA * (1 - e)).multiply(s.q);
    tmpS.copy(s.sc).multiplyScalar(1 - 0.25 * e);
    tmpM.compose(tmpV, tmpQ, tmpS); shardMesh.setMatrixAt(i, tmpM); anyVis = true;
  }
  shardMesh.instanceMatrix.needsUpdate = true;
  shardMat.emissiveIntensity = active ? 0.9 * Math.exp(-Math.max(0, st - SHAT_S) * 0.8) + 0.22 * ss(TL.restoreS, TL.restoreS + 1, st) : 0;
  shardMesh.visible = anyVis;
}

const F = new V3(), P = new V3(), C2 = new V3(), T = new V3();
function formation(d, s, out) {
  const ang = d.a0 + d.w * s;
  if (d.type === 0) out.set(Math.cos(ang) * d.r, d.h + Math.sin(ang * 2 + d.ph) * 6, Math.sin(ang) * d.r);
  else if (d.type === 1) out.set(Math.cos(ang) * d.r, 143 + Math.sin(ang) * d.r, d.dz);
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

const capEl = document.getElementById('caption');
const CAPS = [[0.3, 2.8, '万古石封 · 神躯将醒'], [3.2, 3.0, '石壳崩碎 · 真身现世'], [6.6, 3.0, '神波浩荡 · 光照万古'], [10.4, 3.4, '一剑既出 · 万剑随行'], [15.6, 3.0, '万剑 · 归宗'], [21.2, 4.0, '神归石中 · 复归沉寂']];
let capCur = '';
function updateCaption(st) {
  let txt = '', op = 0;
  for (const [t0, dur, s] of CAPS) if (st >= t0 && st < t0 + dur) { txt = s; op = ss(t0, t0 + 0.6, st) * (1 - ss(t0 + dur - 0.8, t0 + dur, st)); }
  if (txt !== capCur) { capEl.textContent = txt; capCur = txt; }
  capEl.style.opacity = op.toFixed(3);
  const ls = (innerWidth < 600 ? 0.22 : 0.45) + 0.12 * op;
  capEl.style.letterSpacing = ls + 'em';
  capEl.style.paddingLeft = ls + 'em';
}

function applyTimeline(st) {
  const on = st >= 0;
  const crack = on ? ss(0, 2.6, st) * (1 - ss(TL.restoreE - 1.0, TL.restoreE + 1.2, st)) : 0;
  let reveal = 0;
  if (on) reveal = st < TL.restoreS ? lin(SHAT_S, SHAT_E, st) : 1 - lin(TL.restoreS, TL.restoreE - 0.4, st);
  const divine = on ? ss(3.5, 6.0, st) * (1 - ss(20.5, TL.restoreE, st)) : 0;
  const flash = on ? (st > 17.9 ? 1.3 * Math.exp(-(st - 17.9) * 2.5) : 0) + (st > SHAT_S ? 0.5 * Math.exp(-(st - SHAT_S) * 3) : 0) + (st > 10.35 ? 0.25 * Math.exp(-(st - 10.35) * 4) : 0) : 0;
  U.uCrack.value = crack; U.uReveal.value = reveal; U.uDivine.value = divine; U.uFlash.value = flash;
  uHalo.value = on ? ss(4.6, 7.0, st) * (1 - ss(19.0, 21.5, st)) : 0;
  uPillar.value = on ? ss(5.8, 6.8, st) * (1 - ss(18.5, 20.5, st)) : 0;
  uTrail.value = on ? ss(8.5, 9.0, st) * (1 - ss(19.5, 20.5, st)) : 0;
  applyPose(poseAt(st));
  head.rotation.x = 0.12 - 0.32 * (on ? ss(10.9, 12.0, st) * (1 - ss(18.4, 20.0, st)) : 0);
  const eyeK = Math.max(divine, crack * 0.4);
  eyeMat.color.setRGB(0.12 + 4.0 * eyeK, 0.12 + 3.0 * eyeK, 0.12 + 1.4 * eyeK);
  godLight.intensity = divine * 0.35 + flash * 0.8;
  scene.fog.color.copy(FOG_BASE).lerp(FOG_DIVINE, divine * 0.7);
  U.uFogCol.value.set(scene.fog.color.r, scene.fog.color.g, scene.fog.color.b);
  bloom.strength = 0.45 + 0.1 * divine + 0.4 * flash;
  renderer.toneMappingExposure = 0.9 + 0.3 * flash;
  updateCaption(on ? st : -1);
}

/* =========================================================
   后期
   ========================================================= */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.35, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* =========================================================
   交互
   ========================================================= */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tapEl = document.getElementById('tap');
let tapT = -10, lastInteract = -100;
function showTap(x, y) { tapEl.style.left = x + 'px'; tapEl.style.top = y + 'px'; tapT = time; }
function updateTap() {
  const k = (time - tapT) / 0.9;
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
  if (g) { spawnGroundWave(g.point.x, g.point.z, 70, 1.1, 2.6); sfx.ping(); return 'ground'; }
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
let autoRotate = true;
const bRotate = document.getElementById('bRotate'), bSound = document.getElementById('bSound');
document.getElementById('bAwake').onclick = () => { sfx.init(); if (!startSequence()) sfx.chime(0.3); };
bRotate.onclick = () => { autoRotate = !autoRotate; bRotate.classList.toggle('off', !autoRotate); };
bSound.onclick = () => { sfx.init(); sfx.setOn(!sfx.on); bSound.classList.toggle('off', !sfx.on); };

function onResize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h; camera.fov = w / h < 0.8 ? 68 : 55; camera.updateProjectionMatrix();
  renderer.setSize(w, h); composer.setSize(w, h);
  PR.value = renderer.getPixelRatio() * h / 900;
}
addEventListener('resize', onResize);

/* =========================================================
   音效（WebAudio 合成）
   ========================================================= */
function makeSfx() {
  const S = { ctx: null, on: true };
  S.init = () => {
    if (S.ctx || CAPTURE) { if (S.ctx && S.ctx.state === 'suspended') S.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = S.ctx = new AC(); S.master = c.createGain(); S.master.gain.value = 0.7; S.master.connect(c.destination);
    const len = c.sampleRate * 2, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; S.noise = b;
    // 环境低吟
    const pad = c.createGain(); pad.gain.value = 0.045; pad.connect(S.master);
    for (const f of [55, 82.4, 110.3]) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; const lfo = c.createOscillator(); lfo.frequency.value = 0.07 + f * 0.0005; const lg = c.createGain(); lg.gain.value = 0.6; lfo.connect(lg); const g = c.createGain(); g.gain.value = 0.5; lg.connect(g.gain); o.connect(g).connect(pad); o.start(); lfo.start(); }
  };
  const ok = () => S.ctx && S.on;
  S.setOn = v => { S.on = v; if (S.master) S.master.gain.value = v ? 0.7 : 0; };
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
  S.rumble = (d = 3) => { nz(d, 90, 1, 0.9, 'lowpass', d * 0.35); tone(38, d, 0.3, 'sine', d * 0.3); };
  S.boom = (k = 1) => { nz(2.6, 180, 0.7, 1.1 * k, 'lowpass', 0.005); tone(60, 2.2, 0.7 * k, 'sine', 0.005, 0, 28); };
  S.crack = () => { for (let i = 0; i < 7; i++) nz(0.14, 1800 + Math.random() * 2600, 2, 0.35, 'bandpass', 0.002, i * 0.13 + Math.random() * 0.08); };
  S.chime = (k = 1) => { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, 4.5, 0.09 * k, 'sine', 0.04, i * 0.09)); };
  S.whoosh = (dur = 1.2, f0 = 400, f1 = 3000) => { const r = nz(dur, f0, 1.4, 0.5, 'bandpass', dur * 0.5); if (r) r.f.frequency.exponentialRampToValueAtTime(f1, r.t + dur); };
  S.slash = () => { const r = nz(0.5, 6000, 0.8, 0.7, 'highpass', 0.01); tone(1800, 0.6, 0.05, 'triangle', 0.005, 0, 600); };
  S.shimmer = () => { for (let i = 0; i < 16; i++) tone(1400 + Math.random() * 2600, 1.4, 0.025, 'sine', 0.01, Math.random() * 1.3); };
  S.ping = () => { tone(880, 1.6, 0.06, 'sine', 0.01); tone(1320, 1.2, 0.03, 'sine', 0.01, 0.05); };
  return S;
}

/* =========================================================
   主循环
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
  if (DEBUG_POSE) { applyPose(POSES[DEBUG_POSE]); }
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

  // 镜头
  if (!CAPTURE) {
    controls.autoRotate = autoRotate && time - lastInteract > 6;
    controls.update(dt);
    if (camera.position.y < 2.5) camera.position.y = 2.5;
  }
  let sAmp = 0;
  for (let i = shakes.length - 1; i >= 0; i--) { const s = shakes[i]; const a = time - s.t0; if (a > s.dur) { shakes.splice(i, 1); continue; } sAmp += s.sustain ? s.amp * Math.sin(Math.PI * a / s.dur) : s.amp * Math.exp(-a * 3 / s.dur * 1.5); }
  camSaved.copy(camera.position);
  if (sAmp > 0) camera.position.add(tmpV.set(Math.sin(time * 61) + Math.sin(time * 37), Math.sin(time * 53 + 1) + Math.sin(time * 29), Math.sin(time * 47 + 2)).multiplyScalar(sAmp * 0.5));
  composer.render(dt);
  camera.position.copy(camSaved);
}

/* 启动 */
let firstFrame = true;
function hideLoader() { if (!firstFrame) return; firstFrame = false; const l = document.getElementById('loader'); l.style.opacity = 0; setTimeout(() => l.remove(), 1500); }
if (CAPTURE) {
  window.__setCam = (px, py, pz, tx, ty, tz) => { camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz); };
  window.__advance = dt => { step(dt); };
  window.__tapWorld = (x, y, z) => { const v = new V3(x, y, z).project(camera); const cx = (v.x + 1) / 2 * innerWidth, cy = (1 - v.y) / 2 * innerHeight; return handleClick(cx, cy); };
  window.__tapScreen = (u, v) => handleClick(u * innerWidth, v * innerHeight);
  window.__hover = v => { hoverTarget = v; };
  window.__start = () => startSequence();
  step(0.016); hideLoader(); document.getElementById('loader')?.remove();
  window.__ready = true;
} else {
  let prev = performance.now();
  renderer.setAnimationLoop(now => { const dt = Math.min((now - prev) / 1000, 0.05); prev = now; step(dt); hideLoader(); });
}
