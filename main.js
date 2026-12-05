import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* =====================================================================
   莲华元君 · 2.5D 电影级分层景深交互
   ===================================================================== */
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
let seed = 7741;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

/* ---------------- 渲染器 ---------------- */
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07080a);
const FH = 100, FW = FH * 16 / 9;   // 参考画框（位于 z=0 神女平面）
const D0 = 150;                       // 默认镜头距离
const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 1, 6000);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth * (isMobile ? 0.5 : 1), innerHeight * (isMobile ? 0.5 : 1)), 0.45, 0.5, 0.95);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------------- 公共 GLSL ---------------- */
const NOISE = /* glsl */`
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n)); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=0.5; } return s; }
// 维诺边缘距离（裂纹）
float vedge(vec2 p){ vec2 i=floor(p),f=fract(p); float d1=8.0,d2=8.0;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=h22(i+g); vec2 r=g+o-f; float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;} }
  return sqrt(d2)-sqrt(d1); }
vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0,4,2),6.0)-3.0)-1.0,0.0,1.0); }
`;

/* ---------------- 加载 ---------------- */
const loader = new THREE.TextureLoader();
const loadTex = (u, srgb = true) => new Promise((res, rej) => loader.load(u, t => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; res(t);
}, undefined, rej));
const loadImg = u => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });

const meta = await (await fetch('tex/meta.json')).json();
const has = n => !!meta[n];
const [tSky, tRuins, tGround, tLotus, tGod, tStone, tDepth, imgGod] = await Promise.all([
  has('sky') ? loadTex('tex/sky.webp') : null,
  has('ruins') ? loadTex('tex/ruins.webp') : null,
  has('ground') ? loadTex('tex/ground.webp') : null,
  has('lotus') ? loadTex('tex/lotus.webp') : null,
  loadTex('tex/goddess.webp'),
  has('goddess_stone') ? loadTex('tex/goddess_stone.webp') : loadTex('tex/goddess.webp'),
  loadTex('tex/goddess_depth.png', false),
  loadImg('tex/goddess.webp'),
]);

/* ---------------- 背景分层卡片 ---------------- */
// 每层按深度缩放，使默认镜头下与参考画框完全吻合；ext>1 时以镜像 UV 向外延展，转视角时不露边
function layerCard(tex, z, ext, order, opts = {}) {
  const k = (D0 - z) / D0;
  const w = FW * k, h = FH * k;
  const geo = new THREE.PlaneGeometry(w * ext, h * ext);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * ext, 0.5 + (uv.getY(i) - 0.5) * ext);
  }
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uTint: { value: new THREE.Color(1, 1, 1) }, uLift: { value: 0 }, uTime: { value: 0 }, uGold: { value: 0 }, uFade: { value: opts.fadeTop ? 1 : 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uTint; uniform float uLift,uGold,uFade; varying vec2 vUv;
      void main(){ vec4 c=texture2D(map,vUv); float mg=min(c.r,c.b)-c.g; if(mg>0.0) c.rb-=mg; vec3 col=c.rgb*uTint;
        // 神光照亮：中心偏上暖金
        float g=exp(-pow(length((vUv-vec2(0.5,0.62))*vec2(1.6,1.0))*2.2,2.0));
        col+=vec3(1.0,0.78,0.42)*g*uGold*0.18*c.a;
        col+=uLift*vec3(0.9,0.85,0.7)*0.05;
        float a=c.a;
        if(uFade>0.5){ a*=1.0-smoothstep(1.0,1.25,vUv.y); }
        gl_FragColor=vec4(col,a); }`,
    transparent: true, depthWrite: false, depthTest: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, 0, z);
  m.userData.z0 = z;
  m.renderOrder = order;
  scene.add(m);
  return m;
}

const layers = {};
const follow = [];   // [mesh, 跟随系数]：远景部分跟随镜头，压缩视差避免露边
if (tSky) { layers.sky = layerCard(tSky, -900, 2.2, 0); follow.push([layers.sky, 0.9]); }
if (tRuins) { layers.ruins = layerCard(tRuins, -260, 1.6, 2, { fadeTop: true }); follow.push([layers.ruins, 0.55]); }
if (tGround) { layers.ground = layerCard(tGround, 42, 1.7, 20); follow.push([layers.ground, 0]); }

/* ---------------- 神女 ---------------- */
const GM = meta.goddess;
const gAspect = GM.w / GM.h;
const GH = 84, GW = GH * gAspect;      // 神女高度（参考画框单位）
const G_TOP = 43;                        // 头冠顶端位置
const gCY = G_TOP - GH / 2;
const uvToWorld = (u, v, z = 0) => new THREE.Vector3((u - 0.5) * GW, gCY + (0.5 - v) * GH, z);
const ORB = GM.orb || [0.52, 0.28];
const STAFF = Array.isArray(GM.staff && GM.staff[0]) ? GM.staff : [[0.257, 0.548], [0.236, 0.965]];
const orbW = uvToWorld(ORB[0], ORB[1], 4);
const staffA = uvToWorld(STAFF[0][0], STAFF[0][1], 3), staffB = uvToWorld(STAFF[1][0], STAFF[1][1], 3);
const staffW = staffA;

// CPU 端 alpha 采样（点击判定 / 碎石取样）
const aCan = document.createElement('canvas'); aCan.width = 200; aCan.height = Math.round(200 / gAspect);
const aCtx = aCan.getContext('2d', { willReadFrequently: true });
aCtx.drawImage(imgGod, 0, 0, aCan.width, aCan.height);
const aData = aCtx.getImageData(0, 0, aCan.width, aCan.height).data;
const alphaAt = (u, v) => { const x = clamp(Math.floor(u * aCan.width), 0, aCan.width - 1), y = clamp(Math.floor(v * aCan.height), 0, aCan.height - 1); return aData[(y * aCan.width + x) * 4 + 3] / 255; };

const S = {   // 全局状态 uniforms
  uTime: { value: 0 }, uReveal: { value: 0 }, uCrack: { value: 0 }, uGlow: { value: 0 }, uHover: { value: 0 },
  uWind: { value: 0 }, uOrbP: { value: new THREE.Vector2(ORB[0], ORB[1]) }, uFlash: { value: 0 }, uAspect: { value: gAspect },
};

const godMat = new THREE.ShaderMaterial({
  uniforms: { ...S, tTrue: { value: tGod }, tStone: { value: tStone }, tDepth: { value: tDepth } },
  vertexShader: /* glsl */`
    uniform sampler2D tDepth; uniform float uTime,uWind,uReveal;
    varying vec2 vUv; varying float vDep;
    void main(){
      vUv=uv; float d=texture2D(tDepth,uv).r; vDep=d;
      vec3 p=position;
      p.z+=d*9.0;                                // 体积鼓起
      // 衣袂 / 发丝随风：越靠轮廓、越靠下摆，摆幅越大（石像不动）
      float edge=1.0-smoothstep(0.15,0.75,d);
      float low=smoothstep(0.35,1.0,uv.y<0.5?1.0-uv.y*1.6:0.0)+0.35;
      float side=smoothstep(0.1,0.5,abs(uv.x-0.5));
      float w=uWind*uReveal*edge*(0.4+low)*(0.5+side);
      p.x+=sin(uTime*0.9+uv.y*7.0+uv.x*3.0)*w*1.3;
      p.z+=sin(uTime*1.3+uv.y*9.0)*w*1.6;
      p.y+=sin(uTime*0.7+uv.x*6.0)*w*0.35;
      p.y+=sin(uTime*0.5)*0.25*uReveal;           // 神体悬浮呼吸
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tTrue,tStone; uniform float uTime,uReveal,uCrack,uGlow,uHover,uFlash,uAspect; uniform vec2 uOrbP;
    varying vec2 vUv; varying float vDep;
    ${NOISE}
    void main(){
      vec4 tc=texture2D(tTrue,vUv), sc=texture2D(tStone,vUv);
      { float mg=min(tc.r,tc.b)-tc.g; if(mg>0.0) tc.rb-=mg; mg=min(sc.r,sc.b)-sc.g; if(mg>0.0) sc.rb-=mg; }
      vec2 q=vec2(vUv.x*uAspect,vUv.y);
      float dist=length((vUv-uOrbP)*vec2(uAspect,1.0));
      float n=fbm(q*7.0);
      // 碎裂由胸前光球向外扩散
      float front=uReveal*1.35-(dist*0.95+n*0.38);
      float m=smoothstep(-0.03,0.03,front);
      // 裂纹
      float e=vedge(q*16.0+n*1.5);
      float e2=vedge(q*42.0+3.1);
      float grow=uCrack*1.4-(dist*0.8+fbm(q*3.0)*0.5);
      float crack=(1.0-smoothstep(0.0,0.045,e))*smoothstep(0.0,0.12,grow);
      crack+=(1.0-smoothstep(0.0,0.03,e2))*smoothstep(0.15,0.35,grow)*0.6;
      crack*=(1.0-m);
      vec3 stone=sc.rgb*(1.0+uHover*0.12);
      vec3 col=mix(stone,tc.rgb,m);
      float a=mix(sc.a,tc.a,m);
      // 碎裂前沿的金翠熔光
      float rim=exp(-pow(front/0.02,2.0))*step(0.001,uReveal)*(1.0-step(0.999,uReveal));
      vec3 hot=mix(vec3(1.0,0.75,0.35),vec3(0.45,1.0,0.65),n);
      col+=hot*crack*(1.6+sin(uTime*9.0+n*20.0)*0.3)*a;
      col+=hot*rim*1.1*a;
      // 神躯微光：袍上碧色星点闪烁
      vec2 g=floor(q*180.0); float sp=h21(g); vec2 fc=fract(q*180.0)-0.5;
      float tw=step(0.985,sp)*pow(0.5+0.5*sin(uTime*(1.5+sp*4.0)+sp*40.0),6.0)*smoothstep(0.5,0.0,length(fc));
      col+=vec3(0.45,1.0,0.65)*tw*uGlow*m*tc.a*1.6;
      // 光球周围神光漫射
      col+=vec3(0.5,1.0,0.7)*exp(-dist*9.0)*uGlow*0.25*m;
      col*=1.0+uGlow*0.03+uFlash*0.4;
      if(a<0.01) discard;
      gl_FragColor=vec4(col,a);
    }`,
  transparent: true, depthWrite: false, depthTest: false,
});
const goddess = new THREE.Mesh(new THREE.PlaneGeometry(GW, GH, isMobile ? 80 : 140, isMobile ? 140 : 250), godMat);
goddess.position.set(0, gCY, 0);
goddess.renderOrder = 10;
scene.add(goddess);

/* ---------------- 金莲台 ---------------- */
let lotus = null;
if (tLotus) {
  const LM = meta.lotus; const lb = LM.bbox;
  const la = (lb[2] - lb[0]) / (lb[3] - lb[1]);
  const LWd = GW * 1.05, LHt = LWd / la;
  const geo = new THREE.PlaneGeometry(LWd, LHt);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (lb[0] + uv.getX(i) * (lb[2] - lb[0])) / LM.w, 1 - (lb[3] - uv.getY(i) * (lb[3] - lb[1])) / LM.h);
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tLotus }, uGold: S.uGlow, uTime: S.uTime },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float uGold,uTime; varying vec2 vUv;
      void main(){ vec4 c=texture2D(map,vUv); float mg=min(c.r,c.b)-c.g; if(mg>0.0) c.rb-=mg; vec3 col=c.rgb*(0.7+uGold*0.25);
        float l=dot(c.rgb,vec3(0.3,0.5,0.2)); col+=vec3(1.0,0.72,0.3)*smoothstep(0.55,0.95,l)*uGold*0.25*(0.8+0.2*sin(uTime*2.0));
        col=min(col,vec3(0.92));
        gl_FragColor=vec4(col,c.a); }`,
    transparent: true, depthWrite: false, depthTest: false,
  });
  lotus = new THREE.Mesh(geo, mat);
  lotus.position.set(0, gCY - GH / 2 + LHt * 0.12, -3);
  lotus.renderOrder = 8;
  scene.add(lotus);
}

/* ---------------- 虹彩环形光晕 ---------------- */
const haloU = { uScale: { value: 0.42 }, uAlpha: { value: 0.35 }, uPulse: { value: new THREE.Vector4(-1, -1, -1, -1) }, uShake: { value: 0 } };
const HALO_R = 46;
const halo = new THREE.Mesh(new THREE.PlaneGeometry(HALO_R * 3.2, HALO_R * 3.2), new THREE.ShaderMaterial({
  uniforms: { ...haloU, uTime: S.uTime, uGlow: S.uGlow },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform float uScale,uAlpha,uTime,uGlow,uShake; uniform vec4 uPulse; varying vec2 vUv;
    ${NOISE}
    void main(){
      vec2 p=(vUv-0.5)*3.2; float ang=atan(p.y,p.x);
      float r=length(p)/max(uScale,0.01);
      r+=sin(ang*7.0+uTime*3.0)*0.006*uShake+sin(ang*13.0-uTime*5.0)*0.004*uShake;
      // 彩虹色环：外红内紫，柔和色散
      float band=(r-0.78)/0.34;                 // 0..1 = 内->外
      float env=exp(-pow((r-0.95)/0.17,2.0));
      vec3 rainbow=hue(clamp(0.8-band*0.8,0.0,0.85))*env;
      rainbow=mix(vec3(dot(rainbow,vec3(0.33))),rainbow,1.0);
      rainbow*=0.94+0.06*sin(r*90.0);
      // 内层淡青柔光 + 暖金核心
      float inner=smoothstep(1.0,0.0,r);
      vec3 core=mix(vec3(0.9,0.8,0.6),vec3(1.0,0.84,0.5),smoothstep(0.7,0.0,r))*inner*inner*0.16;
      // 外圈雾光
      float outer=exp(-pow((r-1.1)/0.3,2.0))*0.07;
      // 扩散神波
      float pulse=0.0;
      for(int i=0;i<4;i++){ float pr=uPulse[i]; if(pr>0.0){ float dr=r*uScale-pr; pulse+=exp(-pow(dr/0.03,2.0))*(1.0-smoothstep(0.6,1.8,pr)); } }
      // 星尘
      float st=step(0.996,h21(floor(vUv*600.0)))*inner*(0.5+0.5*sin(uTime*3.0+h21(floor(vUv*600.0))*50.0));
      vec3 col=rainbow*0.62+core+vec3(0.9,0.8,0.6)*outer+vec3(0.6,1.0,0.8)*pulse*0.8+vec3(1.0,0.95,0.8)*st*0.6;
      float a=uAlpha;
      gl_FragColor=vec4(col*a,1.0);
    }`,
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
}));
const haloC = new THREE.Vector3(0, orbW.y - 4, -8);
halo.position.copy(haloC);
halo.renderOrder = 5;
scene.add(halo);

/* ---------------- 光球 / 法杖宝珠 ---------------- */
function glowSprite(colorA, colorB, size, order) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 }, uTime: S.uTime, cA: { value: new THREE.Color(colorA) }, cB: { value: new THREE.Color(colorB) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */`uniform float uI,uTime; uniform vec3 cA,cB; varying vec2 vUv; ${NOISE}
      void main(){ vec2 p=(vUv-0.5)*2.0; float r=length(p); float an=atan(p.y,p.x);
        float core=smoothstep(0.32,0.0,r);
        float ring=exp(-pow((r-0.3)/0.03,2.0));
        float swirl=fbm(vec2(an*2.0+uTime*0.8,r*6.0-uTime*1.5));
        float arcs=pow(fbm(vec2(an*4.0-uTime*2.0,r*3.0)),3.0)*smoothstep(0.75,0.3,r)*3.0;
        float glow=exp(-r*3.2);
        vec3 col=cB*core*(1.0+swirl)+cA*ring*1.2+cA*glow*0.7+cA*arcs;
        gl_FragColor=vec4(col*uI,1.0); }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  }));
  m.renderOrder = order; scene.add(m); return m;
}
const orb = glowSprite(0x3dff8a, 0xeaffef, 11, 14);
orb.position.copy(orbW);
const staffGem = glowSprite(0x33ff88, 0xddffe8, 7, 14);
staffGem.position.copy(staffW);
// 法杖碎玉流光：沿杖身的细长光带
const staffLen = staffA.distanceTo(staffB);
const staffBeam = new THREE.Mesh(new THREE.PlaneGeometry(5, staffLen), new THREE.ShaderMaterial({
  uniforms: { uI: { value: 0 }, uTime: S.uTime },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform float uI,uTime; varying vec2 vUv;
    void main(){ float x=abs(vUv.x-0.5)*2.0; float core=exp(-x*x*60.0); float glow=exp(-x*x*6.0)*0.35;
      float flow=0.6+0.4*sin(vUv.y*40.0+uTime*8.0);
      float ends=smoothstep(0.0,0.08,vUv.y)*smoothstep(1.0,0.9,vUv.y);
      gl_FragColor=vec4(vec3(0.35,1.0,0.6)*(core*flow+glow)*ends*uI,1.0); }`,
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
}));
staffBeam.position.copy(staffA).add(staffB).multiplyScalar(0.5);
staffBeam.rotation.z = Math.atan2(staffB.y - staffA.y, staffB.x - staffA.x) + Math.PI / 2;
staffBeam.renderOrder = 14; scene.add(staffBeam);

/* ---------------- 碎石 ---------------- */
const SHARDS = Math.round(520 * Q);
const shardU = { uFly: { value: 0 }, uVis: { value: 1 } };
const shardGeo = new THREE.InstancedBufferGeometry();
shardGeo.copy(new THREE.PlaneGeometry(1, 1));
shardGeo.instanceCount = SHARDS;
{
  const a0 = new Float32Array(SHARDS * 4), a1 = new Float32Array(SHARDS * 4), a2 = new Float32Array(SHARDS * 4);
  let i = 0, guard = 0;
  while (i < SHARDS && guard++ < 50000) {
    const u = rand(), v = rand();
    if (alphaAt(u, v) < 0.7) continue;
    const dist = Math.hypot((u - ORB[0]) * gAspect, v - ORB[1]);
    const trig = (dist * 0.95 + 0.19) / 1.35;
    a0.set([u, v, trig, 1.3 + rand() * 2.8], i * 4);
    const ang = Math.atan2(0.5 - v, u - 0.5) + (rand() - 0.5) * 1.4;
    const sp = 4 + rand() * 14;
    a1.set([Math.cos(ang) * sp, Math.sin(ang) * sp * 0.7 + 3 * rand(), 6 + rand() * 22, rand()], i * 4);
    a2.set([rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1, (rand() - 0.5) * 10], i * 4);
    i++;
  }
  shardGeo.setAttribute('aA', new THREE.InstancedBufferAttribute(a0, 4));
  shardGeo.setAttribute('aV', new THREE.InstancedBufferAttribute(a1, 4));
  shardGeo.setAttribute('aR', new THREE.InstancedBufferAttribute(a2, 4));
  shardGeo.instanceCount = i;
}
const shards = new THREE.Mesh(shardGeo, new THREE.ShaderMaterial({
  uniforms: { ...shardU, uReveal: S.uReveal, uTime: S.uTime, tStone: { value: tStone }, uG: { value: new THREE.Vector4(GW, GH, gCY, 0) } },
  vertexShader: /* glsl */`
    attribute vec4 aA,aV,aR; uniform float uReveal,uFly,uTime; uniform vec4 uG;
    varying vec2 vUv,vL; varying float vAmt,vSeed;
    vec3 rot(vec3 v,vec3 k,float a){ k=normalize(k); return v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.0-cos(a)); }
    void main(){
      float amt=smoothstep(aA.z,aA.z+0.32,uReveal);
      vAmt=amt; vSeed=aV.w; vL=uv;
      float s=aA.w;
      vec3 base=vec3((aA.x-0.5)*uG.x,uG.z+(0.5-aA.y)*uG.y,0.6);
      float fly=1.0-exp(-uFly*0.55);
      vec3 off=vec3(aV.x,aV.y,aV.z)*fly*amt;
      off+=vec3(sin(uTime*0.4+aV.w*30.0),cos(uTime*0.33+aV.w*20.0),sin(uTime*0.27+aV.w*9.0))*2.5*amt*fly;
      off.y-=fly*fly*6.0*amt;
      vec3 lp=vec3((uv-0.5)*s,0.0);
      lp=rot(lp,aR.xyz+0.01,amt*(aR.w+uTime*0.6*sign(aR.w)));
      vec2 lu=(uv-0.5)*s/vec2(uG.x,uG.y);
      vUv=vec2(aA.x+lu.x,aA.y-lu.y);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(base+off+lp,1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tStone; uniform float uVis; varying vec2 vUv,vL; varying float vAmt,vSeed;
    void main(){
      if(vAmt<0.01||uVis<0.01) discard;
      vec2 p=vL-0.5; float a=vSeed*6.2831;
      float d=-1.0;
      for(int i=0;i<5;i++){ float an=a+float(i)*1.31+sin(vSeed*float(i+3)*7.0)*0.6; d=max(d,dot(p,vec2(cos(an),sin(an)))-0.28-0.12*fract(vSeed*float(i+1)*13.7)); }
      if(d>0.0) discard;
      vec4 c=texture2D(tStone,vUv);
      if(c.a<0.6) discard;
      float edge=smoothstep(-0.07,0.0,d);
      vec3 col=c.rgb*1.15+vec3(0.08,0.09,0.08)+vec3(1.0,0.78,0.42)*edge*1.2*(1.0-smoothstep(0.2,0.9,vAmt)+0.35);
      gl_FragColor=vec4(col,smoothstep(0.0,0.08,vAmt)*uVis);
    }`,
  transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
}));
shards.frustumCulled = false;
shards.renderOrder = 12;
scene.add(shards);

/* ---------------- 云海 ---------------- */
function cloudTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const r = 18 + Math.random() * 60, px = 128 + (Math.random() - 0.5) * 120, py = 140 + (Math.random() - 0.5) * 70;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.20)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.shadowColor = 'rgba(255,255,255,0.9)'; x.shadowBlur = 10; x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const tCloud = cloudTex();
const clouds = [];
const NC = Math.round(46 * (isMobile ? 0.7 : 1));
const baseY = gCY - GH / 2;
const horizonY = has('ground') ? (0.5 - (meta.ground.horizon || 0.8)) * FH : -32;
for (let i = 0; i < NC; i++) {
  const front = i % 3 !== 0;
  const z = front ? 4 + rand() * 30 : -30 + rand() * 26;
  const s = 22 + rand() * 40;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(s * 1.6, s), new THREE.ShaderMaterial({
    uniforms: { map: { value: tCloud }, uA: { value: 0.5 + rand() * 0.4 }, uGold: S.uGlow, uWarm: { value: rand() } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float uA,uGold,uWarm; varying vec2 vUv;
      void main(){ vec4 c=texture2D(map,vUv); vec3 tint=mix(vec3(0.78,0.76,0.74),vec3(1.0,0.86,0.62),uWarm*0.6+uGold*0.3);
        vec3 col=tint*(0.75+0.35*vUv.y)*(0.9+uGold*0.35); gl_FragColor=vec4(col,c.a*uA); }`,
    transparent: true, depthWrite: false, depthTest: false,
  }));
  const x = (rand() - 0.5) * (front ? 150 : 200);
  const y = horizonY + (rand() - 0.3) * 10 + Math.abs(x) * 0.03;
  m.position.set(x, y, z);
  m.renderOrder = front ? 15 : 7;
  m.userData = { x0: x, sp: (rand() - 0.5) * 1.4, ph: rand() * TAU };
  scene.add(m); clouds.push(m);
}

/* ---------------- 地平 / 英灵 / 法阵 （投影在前景平原卡片上） ---------------- */
const groundZ = 41;
const gk = (D0 - groundZ) / D0;
const horizonV = has('ground') ? (meta.ground.horizon || meta.ground.bbox[1] / meta.ground.h) : 0.75;   // 平原上沿（图像 v）
const plainTopY = (0.5 - horizonV) * FH * gk + 2.5 * gk;
const plainBotY = -0.5 * FH * gk;
const plainPt = (x, k) => { // k:0=地平线，1=画面底部；x∈[-1,1]
  const y = lerp(plainTopY, plainBotY, Math.pow(k, 1.25));
  const sc = lerp(0.9, 4.6, Math.pow(k, 1.1));
  return { x: x * FW * gk * 0.5 * lerp(0.75, 1.05, k), y, sc };
};

// 符文法阵
const rune = new THREE.Mesh(new THREE.PlaneGeometry(FW * gk * 0.6, FW * gk * 0.6 * 0.2), new THREE.ShaderMaterial({
  uniforms: { uA: { value: 0 }, uTime: S.uTime },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`uniform float uA,uTime; varying vec2 vUv; ${NOISE}
    void main(){ vec2 p=(vUv-0.5)*2.0; float r=length(p); float an=atan(p.y,p.x);
      float rings=0.0;
      rings+=exp(-pow((r-0.96)/0.008,2.0))+exp(-pow((r-0.9)/0.006,2.0))*0.8;
      rings+=exp(-pow((r-0.66)/0.008,2.0))+exp(-pow((r-0.6)/0.005,2.0))*0.7;
      rings+=exp(-pow((r-0.34)/0.008,2.0))+exp(-pow((r-0.12)/0.01,2.0));
      float glyph=step(0.5,h21(vec2(floor((an+uTime*0.15)*40.0),floor(r*30.0))))*step(0.91,r)*step(r,0.95);
      glyph+=step(0.55,h21(vec2(floor((an-uTime*0.2)*28.0),3.0)))*step(0.61,r)*step(r,0.65);
      float spokes=pow(abs(cos(an*6.0+uTime*0.1)),80.0)*step(0.34,r)*step(r,0.6)*0.6;
      float reveal=smoothstep(uA*1.2-0.2,uA*1.2,1.0-r);
      float v=(rings+glyph*0.8+spokes)*smoothstep(1.02,0.97,r)*reveal;
      vec3 col=mix(vec3(1.0,0.75,0.35),vec3(0.5,1.0,0.7),0.35+0.25*sin(an*3.0+uTime));
      gl_FragColor=vec4(col*v*uA*1.6,1.0); }`,
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
}));
{ const p = plainPt(0, 0.2); rune.position.set(0, p.y, groundZ + 0.5); }
rune.renderOrder = 21;
scene.add(rune);

// 英灵剪影纹理
function spiritTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0.15)');
  x.shadowColor = 'rgba(255,255,255,0.9)'; x.shadowBlur = 10; x.fillStyle = g;
  x.beginPath(); x.arc(32, 22, 6, 0, TAU); x.fill();                      // 头
  x.beginPath(); x.moveTo(26, 31); x.quadraticCurveTo(32, 27, 38, 31); x.lineTo(42, 118); x.lineTo(22, 118); x.closePath(); x.fill(); // 长袍
  x.fillRect(41, 18, 2, 100);                                              // 长戈
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const NSP = Math.round(150 * Q);
const spGeo = new THREE.InstancedBufferGeometry(); spGeo.copy(new THREE.PlaneGeometry(1, 2));
{
  const a = new Float32Array(NSP * 4), b = new Float32Array(NSP * 4);
  for (let i = 0; i < NSP; i++) {
    const row = Math.floor(rand() * 7), k = 0.06 + row * 0.12 + rand() * 0.04;
    const side = rand() < 0.5 ? -1 : 1;
    const xx = side * (0.12 + rand() * 0.85);
    const p = plainPt(xx, k);
    a.set([p.x, p.y, p.sc, rand()], i * 4);
    b.set([row / 7 + rand() * 0.15, rand(), (rand() - 0.5) * 2, rand()], i * 4);
  }
  spGeo.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 4));
  spGeo.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4));
  spGeo.instanceCount = NSP;
}
const spU = { uRise: { value: 0 }, uAscend: { value: 0 } };
const spirits = new THREE.Mesh(spGeo, new THREE.ShaderMaterial({
  uniforms: { ...spU, uTime: S.uTime, map: { value: spiritTex() }, uOrb: { value: orbW } },
  vertexShader: /* glsl */`attribute vec4 aP,aB; uniform float uRise,uAscend,uTime; uniform vec3 uOrb;
    varying vec2 vUv; varying float vA,vH;
    void main(){ vUv=uv;
      float r=smoothstep(aB.x,aB.x+0.25,uRise);
      float asc=smoothstep(aB.y*0.6,aB.y*0.6+0.4,uAscend);
      vec3 p=vec3(aP.x,aP.y+(1.0-r)*-1.5*aP.z,0.0);
      vec3 target=vec3(uOrb.x+aB.z*6.0,uOrb.y,-0.5);
      vec3 world=mix(p,target-vec3(0,0,${groundZ.toFixed(1)}),asc*asc);
      float s=aP.z*(1.0-asc*0.8);
      vec3 lp=vec3((uv.x-0.5)*s*1.2,(uv.y-0.5)*s*2.2+s*1.1,0.0);
      lp.y*=1.0+asc*6.0;                                      // 化作流光
      vA=r*(1.0-smoothstep(0.85,1.0,asc))*(0.75+0.25*sin(uTime*3.0+aP.w*20.0)); vH=asc;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(world+lp+vec3(0,0,${groundZ.toFixed(1)}+0.8),1.0); }`,
  fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vA,vH;
    float sdBox(vec2 p,vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.0))+min(max(d.x,d.y),0.0); }
    void main(){ vec2 p=vec2((vUv.x-0.5)*1.1,vUv.y*2.0);       // x∈[-.55,.55], y∈[0,2]
      float head=length(p-vec2(0.0,1.72))-0.1;
      float t=clamp((p.y-0.05)/1.4,0.0,1.0);
      float w=mix(0.2,0.075,pow(t,0.6));                         // 长袍上窄下宽
      float body=sdBox(p-vec2(0.0,0.77),vec2(w,0.72));
      float sh=sdBox(p-vec2(0.0,1.45),vec2(0.13,0.035));
      float spear=sdBox(p-vec2(0.26,1.05),vec2(0.012,1.0));
      float d=min(min(min(head,body),spear),sh);
      float core=smoothstep(0.02,-0.02,d);
      float glow=exp(-max(d,0.0)*14.0)*0.45;
      float fade=smoothstep(0.0,0.6,p.y);
      vec3 col=mix(vec3(0.55,1.0,0.8),vec3(1.0,0.9,0.6),vH);
      gl_FragColor=vec4(col*(core*0.45+glow*0.6)*fade*vA*0.6,1.0); }`,
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
}));
spirits.frustumCulled = false; spirits.renderOrder = 22; scene.add(spirits);

/* ---------------- 粒子：金色浮尘 + 碧色灵光 + 金莲落光 ---------------- */
function points(n, fill, order, size) {
  const g = new THREE.BufferGeometry(); const p = new Float32Array(n * 3), r = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { fill(p, r, i); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aR', new THREE.BufferAttribute(r, 4));
  return g;
}
const dustU = { uA: { value: 0.5 }, uFall: { value: 0 } };
const dust = new THREE.Points(points(Math.round(1600 * Q), (p, r, i) => {
  p.set([(rand() - 0.5) * 240, -60 + rand() * 150, -60 + rand() * 120], i * 3);
  r.set([rand(), rand(), rand(), rand()], i * 4);
}), new THREE.ShaderMaterial({
  uniforms: { ...dustU, uTime: S.uTime, uGlow: S.uGlow, uPR: { value: renderer.getPixelRatio() } },
  vertexShader: /* glsl */`attribute vec4 aR; uniform float uTime,uGlow,uPR; varying float vA; varying vec3 vC;
    void main(){ vec3 p=position; float t=uTime*(0.4+aR.x*0.8);
      p.y=mod(p.y+60.0+t*(1.5+aR.y*3.0)*(1.0+uGlow*1.5),150.0)-60.0;
      p.x+=sin(t*0.6+aR.z*20.0)*3.0; p.z+=cos(t*0.5+aR.w*20.0)*2.0;
      vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv;
      gl_PointSize=uPR*(0.6+aR.w*2.2)*(1.0+uGlow*0.6)*220.0/-mv.z;
      vA=max(0.0,0.4+0.6*sin(uTime*2.0+aR.x*40.0))*(0.35+uGlow*0.9);
      vC=aR.z>0.6?vec3(0.45,1.0,0.65):vec3(1.0,0.82,0.45); }`,
  fragmentShader: `uniform float uA; varying float vA; varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vC*a*a*vA*uA*2.0,1.0); }`,
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
}));
dust.renderOrder = 30; dust.frustumCulled = false; scene.add(dust);

// 金莲落光：从莲台向下倾泻的流光
const rainU = { uA: { value: 0 } };
const lotusY = lotus ? lotus.position.y : baseY;
const rain = new THREE.Points(points(Math.round(700 * Q), (p, r, i) => {
  p.set([(rand() - 0.5) * GW * 1.3, lotusY, -2 + rand() * 6], i * 3);
  r.set([rand(), rand(), rand(), rand()], i * 4);
}), new THREE.ShaderMaterial({
  uniforms: { ...rainU, uTime: S.uTime, uPR: { value: renderer.getPixelRatio() }, uDrop: { value: lotusY - plainTopY + 4 } },
  vertexShader: `attribute vec4 aR; uniform float uTime,uPR,uDrop; varying float vA;
    void main(){ vec3 p=position; float ph=fract(uTime*(0.12+aR.x*0.18)+aR.y);
      p.y-=ph*uDrop; p.x*=1.0+ph*0.5;
      vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv;
      gl_PointSize=uPR*(1.0+aR.z*2.0)*200.0/-mv.z; vA=sin(ph*3.14159)*(0.5+aR.w*0.5); }`,
  fragmentShader: `uniform float uA; varying float vA; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vec3(1.0,0.8,0.4)*a*vA*uA*1.8,1.0); }`,
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
}));
rain.renderOrder = 16; rain.frustumCulled = false; scene.add(rain);

/* ---------------- 镜头 ---------------- */
const cam = { yaw: 0, pitch: 0.02, dist: 1, ty: 0, yawT: 0, pitchT: 0.02, distT: 1, lastInput: -99, shake: 0 };
const YAW_MAX = 0.3, PITCH_MIN = -0.05, PITCH_MAX = 0.14;
let fovBase = 36, viewShiftY = 0;
function fitView() {
  const a = innerWidth / innerHeight;
  // 横屏：完整呈现参考画框高度；竖屏：至少容纳神女身宽
  let visH = FH;
  if (a < 16 / 9) visH = Math.max(FH, Math.min(FH * 1.75, (GW * 1.25) / a));
  if (a > 16 / 9) visH = Math.max(FH * 0.92, FW / a);
  fovBase = 2 * Math.atan(visH / 2 / D0) * 180 / Math.PI;
  viewShiftY = (visH - FH) * 0.25;
  camera.aspect = a;
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.resolution.set(innerWidth * (isMobile ? 0.5 : 1), innerHeight * (isMobile ? 0.5 : 1));
}
fitView();
addEventListener('resize', fitView);

function applyCamera(dt, t) {
  const k = 1 - Math.exp(-dt * 4);
  if (!CAPTURE && t - cam.lastInput > 7) { cam.yawT *= 1 - dt * 0.25; cam.pitchT = lerp(cam.pitchT, 0.02, dt * 0.25); cam.distT = lerp(cam.distT, 1, dt * 0.2); }
  cam.yaw += (cam.yawT - cam.yaw) * k; cam.pitch += (cam.pitchT - cam.pitch) * k; cam.dist += (cam.distT - cam.dist) * k;
  const idleYaw = CAPTURE ? 0 : Math.sin(t * 0.07) * 0.035;
  const yaw = cam.yaw + idleYaw;
  const D = D0 * cam.dist;
  const target = new THREE.Vector3(0, viewShiftY + (1 - cam.dist) * 18, 0);
  camera.position.set(Math.sin(yaw) * Math.cos(cam.pitch) * D, target.y + Math.sin(-cam.pitch) * D, Math.cos(yaw) * Math.cos(cam.pitch) * D);
  const sh = cam.shake;
  if (sh > 0) { camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh; }
  camera.lookAt(target);
  const dir = target.clone().sub(camera.position);
  for (const [m, f] of follow) {
    const k = (m.userData.z0 - camera.position.z) / dir.z;
    m.position.x = (camera.position.x + dir.x * k) * f;
    m.position.y = (camera.position.y + dir.y * k - target.y) * f;
    m.rotation.y = yaw * f; m.rotation.x = -cam.pitch * 0.5 * f;
  }
  camera.fov = fovBase; camera.updateProjectionMatrix();
}

/* ---------------- 音频 ---------------- */
const audio = { ctx: null, master: null, voices: {}, started: false };
const VOICE = { l1: 'audio2/l1.mp3', l2: 'audio2/l2.mp3', l3: 'audio2/l3.mp3', l4: 'audio2/l4.mp3' };
async function initAudio() {
  if (audio.started || CAPTURE) return; audio.started = true;
  const ctx = audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = audio.master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  // 环境：低沉神音 + 风声
  const drone = ctx.createGain(); drone.gain.value = 0; drone.connect(master);
  [55, 82.4, 110.2, 164.8].forEach((f, i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.detune.value = (i - 1.5) * 6; const g = ctx.createGain(); g.gain.value = [0.5, 0.3, 0.18, 0.08][i]; o.connect(g).connect(drone); o.start(); });
  drone.gain.linearRampToValueAtTime(0.07, ctx.currentTime + 4);
  const nb = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate); const nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.6;
  const wg = ctx.createGain(); wg.gain.value = 0.05; ns.connect(bp).connect(wg).connect(master); ns.start();
  audio.wind = wg; audio.windF = bp; audio.drone = drone; audio.noise = nb;
  for (const [k, u] of Object.entries(VOICE)) fetch(u).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(buf => audio.voices[k] = buf).catch(() => { });
}
function playVoice(k) { const a = audio; if (!a.ctx || !a.voices[k]) return; const s = a.ctx.createBufferSource(); s.buffer = a.voices[k]; const g = a.ctx.createGain(); g.gain.value = 1.25; s.connect(g).connect(a.master); s.start(); }
function sfx(type, gain = 1) {
  const a = audio; if (!a.ctx) return; const ctx = a.ctx, t = ctx.currentTime;
  const env = (node, peak, atk, dec) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak * gain, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + atk + dec); node.connect(g).connect(a.master); return g; };
  const noise = (f, q, peak, atk, dec, type = 'lowpass') => { const s = ctx.createBufferSource(); s.buffer = a.noise; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); env(fl, peak, atk, dec); s.start(t, Math.random() * 2); s.stop(t + atk + dec + 0.1); };
  const tone = (f, peak, atk, dec, type = 'sine', f2) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + atk + dec); env(o, peak, atk, dec); o.start(t); o.stop(t + atk + dec + 0.1); };
  if (type === 'rumble') { noise(120, 0.7, 0.5, 0.6, 3.0); tone(38, 0.3, 0.5, 3.0); }
  if (type === 'crack') { noise(2400, 1.5, 0.25, 0.005, 0.25, 'highpass'); noise(600, 2, 0.2, 0.005, 0.4, 'bandpass'); }
  if (type === 'boom') { noise(200, 0.8, 0.8, 0.01, 2.2); tone(60, 0.6, 0.01, 1.8, 'sine', 28); }
  if (type === 'chime') { [523.25, 783.99, 1046.5, 1567.98].forEach((f, i) => tone(f, 0.08 / (i + 1), 0.01, 3.5)); }
  if (type === 'swell') { tone(220, 0.08, 2.0, 2.5, 'triangle'); tone(330, 0.06, 2.0, 2.5, 'sine'); tone(440, 0.04, 2.2, 2.5, 'sine'); }
  if (type === 'ping') { tone(1174.66, 0.05, 0.005, 1.4); tone(1760, 0.025, 0.005, 1.0); }
}

/* ---------------- 觉醒时间轴 ---------------- */
let seqT = -1;               // <0 表示沉睡
const SEQ_LEN = 31;
const EVENTS = [
  [0.0, () => { sfx('rumble'); sfx('crack'); }],
  [0.9, () => sfx('crack', 0.8)], [1.8, () => sfx('crack', 0.9)], [2.6, () => sfx('crack', 1.0)],
  [2.9, () => playVoice('l1')],
  [3.4, () => { sfx('boom'); flash = 1; }],
  [5.2, () => sfx('chime')],
  [6.0, () => pulse(0)], [7.2, () => pulse(1)], [8.4, () => pulse(2)],
  [6.0, () => sfx('swell')],
  [8.9, () => playVoice('l2')],
  [10.4, () => { sfx('boom', 0.6); sfx('chime', 0.7); }],
  [12.6, () => playVoice('l3')],
  [13.0, () => sfx('swell', 1.2)],
  [18.6, () => { sfx('chime', 0.8); pulse(3); }],
  [21.8, () => playVoice('l4')],
  [22.5, () => sfx('rumble', 0.7)],
  [27.6, () => sfx('crack', 0.5)],
];
let evIdx = 0, flash = 0;
const pulses = [-1, -1, -1, -1];
const pulse = i => { pulses[i] = 0.01; };

function startSequence() {
  if (seqT >= 0) return false;
  seqT = 0; evIdx = 0; return true;
}

function updateSequence(dt) {
  const t = seqT;
  let reveal = 0, crack = 0, glow = 0, haloS = 0.42, haloA = 0.32, orbI = 0.1, staffI = 0.08, wind = 0, runeA = 0, rise = 0, ascend = 0, rainA = 0, fly = 0, shake = 0, haloShake = 0;
  if (t >= 0) {
    crack = ss(0, 3.2, t) * (1 - ss(27.0, 29.5, t));
    reveal = ss(3.2, 6.0, t) * (1 - ss(23.8, 27.6, t));
    fly = Math.max(0, t - 3.2);
    glow = ss(4.5, 8.0, t) * (1 - ss(22.0, 26.0, t));
    orbI = lerp(0.1, 0.75, ss(4.8, 7.0, t)) * (1 - ss(22.5, 26.5, t)) + 0.1 * ss(22.5, 26.5, t);
    orbI += ss(10, 10.6, t) * (1 - ss(10.6, 12, t)) * 0.35;
    haloS = lerp(0.42, 1.0, ss(5.5, 9.5, t)) - ss(22.0, 26.5, t) * 0.58;
    haloA = lerp(0.32, 0.85, ss(5.0, 8.5, t)) - ss(22.5, 26.5, t) * 0.53;
    haloShake = ss(10, 11, t) * (1 - ss(19, 21, t));
    staffI = lerp(0.08, 1.2, ss(9.8, 10.6, t)) * (1 - ss(21.0, 24.0, t)) + 0.08 * ss(21, 24, t);
    wind = ss(5.5, 9.0, t) * (1 - ss(22.5, 25.5, t)) * (1 + 0.6 * ss(13, 15, t) * (1 - ss(19, 21, t)));
    runeA = ss(10.4, 13.0, t) * (1 - ss(20.5, 23.5, t));
    rise = lin(12.8, 17.5, t);
    ascend = lin(18.6, 21.8, t);
    if (t > 21.8) { rise = 0; ascend = 0; }
    rainA = ss(10.4, 12, t) * (1 - ss(20, 23, t));
    shake = (ss(0, 3.2, t) * 0.25 + Math.exp(-Math.pow((t - 3.5) / 0.35, 2)) * 1.6 + Math.exp(-Math.pow((t - 10.5) / 0.3, 2)) * 0.6) * (t < 12 ? 1 : 0);
    while (evIdx < EVENTS.length && EVENTS[evIdx][0] <= t) { EVENTS[evIdx][1](); evIdx++; }
    seqT += dt;
    if (seqT > SEQ_LEN) { seqT = -1; shardU.uFly.value = 0; }
  }
  S.uReveal.value = reveal; S.uCrack.value = crack; S.uGlow.value = glow; S.uWind.value = wind;
  if (t >= 0) shardU.uFly.value = fly;
  haloU.uScale.value = haloS; haloU.uAlpha.value = haloA; haloU.uShake.value = haloShake;
  orb.material.uniforms.uI.value = orbI; staffGem.material.uniforms.uI.value = staffI * 0.6; staffBeam.material.uniforms.uI.value = staffI;
  shardU.uVis.value = t < 0 ? 0 : (1 - ss(7.5, 10.5, t)) + ss(21.8, 23.6, t);
  rune.material.uniforms.uA.value = runeA; spU.uRise.value = rise; spU.uAscend.value = ascend; rainU.uA.value = rainA;
  cam.shake = shake;
  for (let i = 0; i < 4; i++) if (pulses[i] > 0) { pulses[i] += dt * 0.55; if (pulses[i] > 2) pulses[i] = -1; }
  haloU.uPulse.value.set(...pulses);
  flash = Math.max(0, flash - dt * 1.6); S.uFlash.value = flash;
  // 环境光：神光照亮云层与废墟
  const gold = glow;
  for (const l of Object.values(layers)) { l.material.uniforms.uGold.value = gold; }
  if (layers.sky) layers.sky.material.uniforms.uTint.value.setScalar(0.9 + gold * 0.08 + flash * 0.3);
  if (layers.ruins) layers.ruins.material.uniforms.uTint.value.setScalar(0.88 + gold * 0.08 + flash * 0.25);
  if (layers.ground) layers.ground.material.uniforms.uTint.value.setScalar(0.88 + gold * 0.06 + flash * 0.2);
  bloom.strength = 0.4 + glow * 0.3 + flash * 0.7;
  dustU.uA.value = 0.45 + glow * 0.3;
  if (audio.wind) { audio.wind.gain.value = 0.04 + wind * 0.06; audio.windF.frequency.value = 380 + wind * 300; }
}

/* ---------------- 交互 ---------------- */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tapEl = document.getElementById('tap');
function tapFx(x, y) {
  tapEl.animate([{ opacity: 0.95, transform: 'scale(0.3)' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 750, easing: 'cubic-bezier(.2,.7,.3,1)' });
  tapEl.style.left = x + 'px'; tapEl.style.top = y + 'px';
}
function hitGoddess(cx, cy) {
  ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const h = raycaster.intersectObject(goddess)[0];
  if (!h) return false;
  return alphaAt(h.uv.x, 1 - h.uv.y) > 0.4 || (Math.abs(h.uv.x - 0.5) < 0.3 && h.uv.y > 0.25);
}
let drag = null; const pts = new Map();
const el = renderer.domElement;
el.addEventListener('pointerdown', e => {
  initAudio(); el.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: 0, pinch: pts.size === 2 ? dist2() : 0, d0: cam.distT };
  cam.lastInput = clock.elapsedTime;
});
function dist2() { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }
el.addEventListener('pointermove', e => {
  if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (drag) {
    if (pts.size >= 2 && drag.pinch) { cam.distT = clamp(drag.d0 * drag.pinch / dist2(), 0.5, 1.12); drag.moved = 99; }
    else {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      cam.yawT = clamp(cam.yawT - dx * 0.0022, -YAW_MAX, YAW_MAX);
      cam.pitchT = clamp(cam.pitchT + dy * 0.0012, PITCH_MIN, PITCH_MAX);
    }
    drag.x = e.clientX; drag.y = e.clientY; cam.lastInput = clock.elapsedTime;
  } else {
    hoverTarget = hitGoddess(e.clientX, e.clientY) && seqT < 0 ? 1 : 0;
    el.style.cursor = hoverTarget ? 'pointer' : 'grab';
  }
});
const up = e => {
  pts.delete(e.pointerId);
  if (drag && drag.moved < 10) {
    tapFx(e.clientX, e.clientY);
    if (hitGoddess(e.clientX, e.clientY)) startSequence(); else sfx('ping');
  }
  if (pts.size === 0) drag = null;
};
el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
el.addEventListener('wheel', e => { cam.distT = clamp(cam.distT * (1 + e.deltaY * 0.0008), 0.5, 1.12); cam.lastInput = clock.elapsedTime; }, { passive: true });
let hoverTarget = 0;

/* ---------------- 主循环 ---------------- */
const clock = new THREE.Timer(); clock.elapsedTime = 0;
let simT = 0;
function step(dt) {
  simT += dt;
  S.uTime.value = simT;
  S.uHover.value += (hoverTarget - S.uHover.value) * Math.min(1, dt * 6);
  updateSequence(dt);
  for (const c of clouds) { const u = c.userData; c.position.x = u.x0 + Math.sin(simT * 0.05 * u.sp + u.ph) * 6 + simT * u.sp * 0.3 % 0; c.lookAt(camera.position); }
  applyCamera(dt, simT);
  composer.render();
}
if (DEBUG_T !== null) { startSequence(); for (let t = 0; t < DEBUG_T; t += 1 / 30) { simT += 1 / 30; S.uTime.value = simT; updateSequence(1 / 30); } }

// 调试 / 录制钩子
window.__advance = dt => step(dt);
window.__setCam = (yaw = 0, pitch = 0.02, dist = 1) => { cam.yaw = cam.yawT = yaw; cam.pitch = cam.pitchT = pitch; cam.dist = cam.distT = dist; };
window.__click = () => startSequence();
window.__state = () => ({ seqT, simT });
window.__tap = (u, v) => tapFx(u * innerWidth, v * innerHeight);

function loop() {
  clock.update(); const dt = Math.min(0.05, clock.getDelta()); clock.elapsedTime += dt;
  step(dt);
  requestAnimationFrame(loop);
}
const veil = document.getElementById('veil');
if (CAPTURE) { veil.style.display = 'none'; step(1 / 30); window.__ready = true; }
else { step(0.016); requestAnimationFrame(() => { veil.style.opacity = 0; }); loop(); }
document.addEventListener('visibilitychange', () => { if (audio.ctx) document.hidden ? audio.ctx.suspend() : audio.ctx.resume(); });
