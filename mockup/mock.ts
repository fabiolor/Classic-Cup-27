import * as THREE from 'three';
import { Match } from './src/sim/match';
import { PITCH, AREA, CIRCLE, GOAL } from './src/sim/constants';
import { Figure, Squad } from './src/render/figure';
import { ballMesh } from './src/render/stadium';
import { KITS } from './src/render/view';
import { Effects } from './src/render/fx';
import { celMaterial, env, ink, lineMaterial } from './src/render/toon';
import { NOISE, STAND } from './glsl';

const { hx, hz } = PITCH, Q = new URLSearchParams(location.search);
const W = innerWidth, H = innerHeight;
const rand = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), C = (h: number) => new THREE.Color(h);

export interface Weather { sun: THREE.Vector3; on: number; warm: number[]; shade: number; rim: number; top: number; mid: number; low: number; cloudL: number; cloudD: number; cover: number; rain: number; wet: number; mud: number; snow: number; ice: number; haze: number; hazeK: number; fill: number; lights: number }
const base: Weather = { sun: V(0.40, 0.44, 0.64), on: 1, warm: [1.10, 1.03, 0.88], shade: 0x7a86cc, rim: 0xfff0c0, top: 0x1f6fd8, mid: 0x62b4f4, low: 0xd3f0ff, cloudL: 0xffffff, cloudD: 0x9fbfe8, cover: 0.5, rain: 0, wet: 0, mud: 0, snow: 0, ice: 0, haze: 0xbfe4ff, hazeK: 0.35, fill: 1, lights: 0 };
const WEATHER: Record<string, Weather> = {
  sole: base,
  sera: { ...base, sun: V(-0.62, 0.34, 0.62), warm: [1.22, 0.94, 0.66], shade: 0x7468bb, rim: 0xffc070, top: 0x3a5fc0, mid: 0xf0a878, low: 0xffdf9e, cloudL: 0xffe2b0, cloudD: 0xc07a98, haze: 0xffc890, hazeK: 0.45, lights: 0.4 },
  pioggia: { ...base, on: 0, shade: 0xb4c3dc, rim: 0xdcecff, top: 0x3c4a62, mid: 0x6a7d96, low: 0xa9b9c8, cloudL: 0x8d9cb2, cloudD: 0x46546c, cover: 0.85, rain: 1, wet: 1, haze: 0x8fa3b8, hazeK: 0.75, fill: 0.98, lights: 1 },
  fango: { ...base, sun: V(-0.5, 0.42, 0.46), warm: [1.15, 1.0, 0.78], shade: 0x7f83bd, rim: 0xffe0a0, top: 0x3d7ac0, mid: 0x93bfe0, low: 0xffeac0, cloudL: 0xfff4dc, cloudD: 0x8b93b8, cover: 0.68, wet: 0.45, mud: 1, haze: 0xe8dcc0, hazeK: 0.4 },
  neve: { ...base, sun: V(0.5, 0.5, 0.5), on: 0, shade: 0xc9d6f2, rim: 0xffffff, top: 0x7d92b8, mid: 0xb4c6de, low: 0xe9f1fa, cloudL: 0xe6edf7, cloudD: 0x9fb1cd, cover: 0.85, snow: 1, haze: 0xdce8f5, hazeK: 0.8, fill: 1.0, lights: 0.7 },
  ghiaccio: { ...base, sun: V(-0.7, 0.34, 0.42), warm: [1.12, 0.98, 0.86], shade: 0x7f9ae0, rim: 0xffe6c0, top: 0x2f66b8, mid: 0x9fd0f2, low: 0xffe9d2, cloudL: 0xfff2e6, cloudD: 0x9db0dc, cover: 0.4, snow: 0.5, ice: 1, haze: 0xd8ecff, hazeK: 0.4 },
};
const w = WEATHER[Q.get('w') ?? 'sole']; if (Q.get('sun')) { const [a, b, c] = Q.get('sun')!.split(',').map(Number); w.sun = V(a, b, c); }
const sun = w.sun.clone().normalize();
env.uSun.value.copy(sun); env.uSunOn.value = w.on; env.uShade.value.set(w.shade); env.uWarm.value.setRGB(w.warm[0], w.warm[1], w.warm[2]); env.uRimC.value.set(w.rim);
env.uMud.value = w.mud * 0.62; env.uWet.value = w.rain; env.uSnow.value = w.snow > 0.9 ? 1 : 0; env.uFill.value = w.fill;

const canvas = document.getElementById('c') as HTMLCanvasElement;
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(devicePixelRatio); r.setSize(W, H, false); r.shadowMap.enabled = true; r.toneMapping = THREE.NoToneMapping;
r.getDrawingBufferSize(ink.res.value);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(34, W / H, 0.3, 900);

// ------------------------------------------------------------------ sky
scene.add(new THREE.Mesh(new THREE.SphereGeometry(600, 40, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, toneMapped: false,
  uniforms: { a: { value: C(w.top) }, b: { value: C(w.mid) }, c: { value: C(w.low) }, cl: { value: C(w.cloudL) }, cd: { value: C(w.cloudD) }, cover: { value: w.cover }, ...env },
  vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform vec3 a,b,c,cl,cd; uniform float cover; varying vec3 d; ${NOISE} uniform vec3 uSun; uniform float uSunOn;
  void main(){ vec3 n=normalize(d); float y=max(n.y,0.); vec3 o=mix(c,b,smoothstep(0.,.22,y)); o=mix(o,a,smoothstep(.15,.75,y));
    // heaped clouds: flat bases, bulging tops, three painted tones
    float az=atan(n.z,n.x)*3.4; for(int i=0;i<3;i++){ float k=float(i),lift=.05+k*.13; vec2 p=vec2(az*(1.5-k*.3)+k*7.3,(y-lift)*(9.-k*2.));
      float body=fbm(p*vec2(1.,1.3)+vec2(k*3.,0.))*1.25+.18*vn(p*4.); float m=body-(1.12-cover*.62)-abs(p.y-.35)*.36; 
      float e=smoothstep(0.,.012,m); float t=fbm(p*vec2(1.,1.3)+vec2(k*3.,0.)+vec2(uSun.x*.16,-.2))*1.25-body;
      vec3 q=mix(cl,cd,smoothstep(-.02,.0,t)*.55+smoothstep(.10,.12,t)*.45); q=mix(q,c,.25+.2*k*.5); o=mix(o,q,e*step(-.02,y-lift)); }
    float s=max(dot(n,uSun),0.); o+=vec3(1.,.9,.6)*(pow(s,60.)*.35+smoothstep(.9985,.9988,s))*uSunOn;
    gl_FragColor=vec4(o,1.);
    #include <colorspace_fragment>
  }` })));

// ------------------------------------------------------------------ ground
const mx = hx + 6, mz = hz + 6;
function tex(cw: number, ch: number, draw: (c: CanvasRenderingContext2D) => void) { const c = document.createElement('canvas'); c.width = cw; c.height = ch; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; }
const lines = tex(mx * 2 * 38, mz * 2 * 38, (c) => {
  c.fillStyle = '#000'; c.fillRect(0, 0, 9999, 9999); c.scale(38, 38); c.translate(mx, mz); c.strokeStyle = c.fillStyle = '#fff'; c.lineWidth = 0.14;
  c.strokeRect(-hx, -hz, hx * 2, hz * 2); c.beginPath(); c.moveTo(0, -hz); c.lineTo(0, hz); c.stroke(); c.beginPath(); c.arc(0, 0, CIRCLE, 0, 7); c.stroke();
  for (const x of [0, hx - AREA.spot, AREA.spot - hx]) { c.beginPath(); c.arc(x, 0, 0.15, 0, 7); c.fill(); }
  for (const s of [-1, 1]) { c.strokeRect(s > 0 ? hx - AREA.depth : -hx, -AREA.hz, AREA.depth, AREA.hz * 2); c.strokeRect(s > 0 ? hx - 5 : -hx, -8.5, 5, 17);
    const a = Math.acos((AREA.depth - AREA.spot) / 5); c.beginPath(); c.arc(s * (hx - AREA.spot), 0, 5, s > 0 ? Math.PI - a : -a, s > 0 ? Math.PI + a : a); c.stroke(); }
});
const tracks = document.createElement('canvas'); tracks.width = mx * 2 * 40; tracks.height = mz * 2 * 40;
const tctx = tracks.getContext('2d')!; tctx.fillStyle = '#000'; tctx.fillRect(0, 0, 9999, 9999); tctx.scale(40, 40); tctx.translate(mx, mz);
const trackTex = new THREE.CanvasTexture(tracks); trackTex.anisotropy = 8;
const mirror = new THREE.WebGLRenderTarget(W * devicePixelRatio, H * devicePixelRatio, { samples: 4 });
const gu = { uLines: { value: lines }, uTracks: { value: trackTex }, uMirror: { value: mirror.texture }, uTM: { value: new THREE.Matrix4() }, uWetG: { value: w.wet }, uRain: { value: w.rain }, uMudG: { value: w.mud }, uSnowG: { value: w.snow }, uIce: { value: w.ice }, uHaze: { value: C(w.haze) }, uHazeK: { value: w.hazeK }, uShade: env.uShade, uWarm: env.uWarm, uSun: env.uSun, uSunOn: env.uSunOn, uSkyC: { value: C(w.mid) } };
const gm = new THREE.MeshLambertMaterial({ color: 0xffffff });
gm.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, gu);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gp; varying vec4 mp; uniform mat4 uTM;').replace('#include <project_vertex>', '#include <project_vertex>\n gp=(modelMatrix*vec4(position,1.)).xyz; mp=uTM*vec4(gp,1.);');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
  varying vec3 gp; varying vec4 mp; uniform sampler2D uLines,uTracks,uMirror; uniform float uWetG,uRain,uMudG,uSnowG,uIce,uHazeK; uniform vec3 uHaze,uShade,uWarm,uSkyC; ${NOISE} ${STAND}
  float q3(float v){ return floor(v*3.999)/3.; }
  vec2 ripples(vec2 p){ vec2 o=vec2(0.); for(int k=0;k<2;k++){ vec2 g=p*(1.6+float(k)*.9)+float(k)*5.; vec2 i=floor(g),f=fract(g)-.5; vec2 h=h22(i)-.5; vec2 d=f-h*.5; float r=length(d),R=h21(i+3.)*.42; float ring=exp(-pow((r-R)*26.,2.)); o+=d/max(r,.01)*ring*step(.25,h21(i+9.)); } return o; }`)
  .replace('#include <opaque_fragment>', `
  vec2 p=gp.xz, uv=vec2((p.x+${mx}.)/${mx * 2}.,1.-(p.y+${mz}.)/${mz * 2}.); bool inside=abs(p.x)<${mx}.&&abs(p.y)<${mz}.;
  float dist_=length(cameraPosition-gp), fade=clamp(1.-dist_/85.,0.,1.);
  float dl=reflectedLight.directDiffuse.r*3.1416/ max(uSun.y,.05); float cst=smoothstep(.35,.5,dl);
  float st=standShade(gp+vec3(0.,.01,0.)); float lit=cst*(1.-st)*uSunOn;
  // --- grass: broad washes, then brush strokes, then blades
  float mow=step(.5,fract((p.x+${hx}.)/8.)); float mow2=step(.5,fract((p.y+${hz}.)/9.));
  float wash=fbm(p*.22), str=vn(vec2(p.x*5.+p.y*1.2,p.y*1.4)+vn(p*2.)*2.), bl=vn(vec2(p.x*34.,p.y*9.));
  float t=mow*.42+mow2*.10+(wash-.5)*.75+(str-.5)*.42*fade+.24; t=mix(t,q3(clamp(t,0.,1.)),.72);
  vec3 g=mix(vec3(.050,.235,.030),vec3(.20,.48,.045),clamp(t,0.,1.)); g=mix(g,vec3(.36,.55,.06),smoothstep(.62,.66,wash)*.35);
  g*=1.+(step(.74,bl)*.34-step(bl,.22)*.26)*fade;
  float ln=inside?texture2D(uLines,uv).r:0.; ln*=smoothstep(.12,.42,vn(p*7.)+.28); vec4 tr=inside?texture2D(uTracks,uv):vec4(0.);
  float low=fbm(p*.19+vec2(3.7,1.3))*.72+fbm(p*.55+9.)*.36; float wear=exp(-pow(length(p*vec2(1.,.8))/13.,2.))*.16+exp(-pow((abs(p.x)-36.)/7.,2.)-pow(p.y/9.,2.))*.2;
  vec3 alb=g; float lineK=ln*.95; vec3 lineC=vec3(.95,.97,.93); float water=0., gloss=0.; vec2 rip=vec2(0.);
  // --- mud
  if(uMudG>0.){ float m=low+wear+.10*vn(p*3.)+tr.r*.13; float mk=smoothstep(.50,.53,m); float mt=q3(clamp(fbm(p*2.3)*.8+vn(vec2(p.x*9.,p.y*4.))*.35-tr.r*.45,0.,1.));
    vec3 md=mix(vec3(.085,.040,.016),vec3(.34,.185,.075),mt); md*=1.+.22*step(.78,vn(p*16.)); alb=mix(g*vec3(.86,.80,.7),md,mk); alb=mix(alb,vec3(.05,.022,.01),smoothstep(.485,.50,m)*(1.-smoothstep(.53,.545,m))*.7);
    lineK*=1.-mk*.72; gloss=mk*.30; water=smoothstep(.655,.665,m); rip=vec2(fbm(p*3.)-.5)*.05; }
  // --- rain
  if(uRain>0.){ alb*=.70; gloss=.30; water=smoothstep(.555,.565,low+wear*.5-.055); rip=ripples(p)*.10+vec2(fbm(p*5.)-.5)*.02; lineK*=.9; }
  // --- snow
  if(uSnowG>0.){ float d=fbm(p*.5)*.6+vn(p*4.)*.25; float cov=uSnowG>.9?1.:smoothstep(.40,.43,low+.08*vn(p*5.)-wear*.5); vec3 sn=mix(vec3(.60,.70,.90),vec3(.93,.96,1.),q3(clamp(d*1.3+mow*.12,0.,1.)));
    float pr=smoothstep(.25,.5,tr.r); sn=mix(sn,vec3(.40,.52,.76),pr*.9); sn+=smoothstep(.2,.5,tr.g)*(1.-pr)*.12; sn+=step(.985,h21(floor(p*26.)))*.4*fade;
    alb=mix(g*vec3(.8,.9,.95),sn,cov); lineC=mix(vec3(.95),vec3(.05,.16,.62),step(.9,uSnowG)); lineK=ln*(uSnowG>.9?.85:.8); }
  // --- ice
  float ice=0.; if(uIce>0.){ ice=smoothstep(.50,.51,low+wear*.8); vec2 cg=p*.62; vec2 ci=floor(cg),cf=fract(cg); float d1=9.,d2=9.; for(int a=-1;a<2;a++)for(int b=-1;b<2;b++){ vec2 o=vec2(a,b),pt=o+h22(ci+o)-cf; float e=length(pt+.12*vn(p*3.)); if(e<d1){d2=d1;d1=e;}else if(e<d2)d2=e; }
    float crack=1.-smoothstep(.015,.05,d2-d1); vec3 ic=mix(vec3(.30,.62,.82),vec3(.70,.90,.98),q3(clamp(fbm(p*1.2)*1.2,0.,1.))); ic=mix(ic,vec3(1.),crack*.85+.5*smoothstep(.2,.5,tr.g)*.6); ic=mix(ic,vec3(.95,.99,1.),step(.93,fract((p.x+p.y*.6)*.35+.2*vn(p)))*.35);
    alb=mix(alb,ic,ice); lineK=mix(lineK,ln*.5,ice); rip=vec2(vn(p*2.)-.5)*.02; gloss=.05; }
  alb=mix(alb,lineC,lineK*(1.-water));
  vec3 dark=alb*uShade*vec3(1.0,1.06,1.05), light=alb*uWarm*1.12; vec3 o=uSunOn>.5?mix(dark,light,lit):alb*uShade*mix(.70,1.06,cst)*1.18;
  // --- reflections
  vec2 m2=mp.xy/mp.w; vec3 vdir=normalize(cameraPosition-gp); float fr=.42+.58*pow(1.-vdir.y,2.); vec3 rf=texture2D(uMirror,m2+rip*vec2(1.,1.6)).rgb;
  float body=water; vec3 wc=mix(mix(vec3(.05,.085,.10),vec3(.11,.055,.022),uMudG),rf,fr*mix(.95,.72,uMudG)); wc+=length(rip)*uRain*2.2*vec3(.35,.42,.5);
  o=mix(o,rf,gloss*(uRain>0.?.62:.5)*fr*(1.-water)*(.45+.55*bl)); o=mix(o,wc,body);
  float shore=uRain>0.?smoothstep(.540,.556,low+wear*.5-.055)*(1.-smoothstep(.556,.566,low+wear*.5-.055)):0.; o=mix(o,vec3(.75,.85,.92),smoothstep(.565,.569,low+wear*.5-.055)*(1.-smoothstep(.569,.576,low+wear*.5-.055))*uRain*.55); o*=1.-shore*.4;
  o=mix(o,mix(o,rf,.48*fr)+pow(max(dot(reflect(-uSun,vec3(0.,1.,0.)),vdir),0.),70.)*vec3(1.,.9,.7)*uSunOn*(1.-st),ice);
  if(!inside){ vec3 tk=mix(vec3(.50,.13,.07),vec3(.62,.19,.10),q3(vn(p*vec2(1.,3.))))*(uSnowG>.9?0.:1.)+(uSnowG>.9?vec3(.80,.87,.98):vec3(0.)); o=(uSunOn>.5?mix(tk*uShade*.7,tk*uWarm,lit):tk*uShade*.95); o=mix(o,rf,uRain*.35*fr); }
  o=mix(o,uHaze,uHazeK*smoothstep(45.,190.,dist_));
  outgoingLight=o;
  #include <opaque_fragment>`);
};
const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 320), gm); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const dl = new THREE.DirectionalLight(0xffffff, 1); // only feeds the shadow map
const key = w.on ? sun : V(0.12, 1, 0.1).normalize(); dl.castShadow = true; dl.shadow.mapSize.set(4096, 4096); dl.shadow.bias = -0.0005; dl.shadow.normalBias = 0.02; if (!w.on) { dl.shadow.radius = 9; r.shadowMap.type = THREE.VSMShadowMap; }
Object.assign(dl.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 160 }); dl.intensity = w.on ? 1 / Math.max(sun.y, 0.05) * Math.max(sun.y, 0.05) : 1; scene.add(dl, dl.target);

// ------------------------------------------------------------------ stadium
const solid = (g: THREE.BufferGeometry, c: number, x: number, y: number, z: number, o: { edge?: boolean; cast?: boolean; map?: THREE.Texture } = {}) => {
  const m = new THREE.Mesh(g, celMaterial(c, o.map ?? null, 'flat')); m.position.set(x, y, z); m.castShadow = !!o.cast; scene.add(m);
  if (o.edge !== false) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: 0x1b2440 })); m.add(e); }
  return m;
};
const box = (a: number, b: number, c: number) => new THREE.BoxGeometry(a, b, c);
const fanTex = (umbrella: boolean) => tex(1024, 256, (c) => {
  const shirts = ['#1f6fe5', '#1f6fe5', '#ffffff', '#d7202f', '#1f6fe5', '#f2b92a', '#2b3a67', '#d7202f'], hair = ['#3b2418', '#1b1720', '#d9982e', '#5b2f1a', '#1b1720', '#8d3f22', '#cfd4de', '#2b1d18'], skin = ['#ffd3ad', '#e5a878', '#ffd3ad', '#a9683f', '#ffd3ad', '#e5a878', '#ffd3ad', '#8a5230'];
  for (let i = 0; i < 8; i++) { c.save(); c.translate(i * 128 + 64, 0); c.lineWidth = 6; c.strokeStyle = '#1a1730'; c.lineJoin = c.lineCap = 'round';
    const up = i % 3 !== 1 && !umbrella;
    for (const s of [-1, 1]) { c.strokeStyle = '#1a1730'; c.lineWidth = 24; c.beginPath(); c.moveTo(s * 26, 160); c.lineTo(s * (up ? 46 : 42), up ? 70 + i * 3 : 214); c.stroke(); c.strokeStyle = skin[i]; c.lineWidth = 14; c.stroke(); }
    c.strokeStyle = '#1a1730'; c.lineWidth = 6; c.fillStyle = shirts[i]; c.beginPath(); c.moveTo(-34, 256); c.lineTo(-36, 160); c.quadraticCurveTo(0, 138, 36, 160); c.lineTo(34, 256); c.fill(); c.stroke();
    c.fillStyle = 'rgba(20,20,90,.28)'; c.beginPath(); c.moveTo(6, 256); c.lineTo(12, 152); c.lineTo(36, 160); c.lineTo(34, 256); c.fill();
    c.fillStyle = skin[i]; c.beginPath(); c.ellipse(0, 112, 31, 34, 0, 0, 7); c.fill(); c.stroke();
    c.fillStyle = hair[i]; c.beginPath(); c.moveTo(-35, 116); c.lineTo(-40, 84); c.lineTo(-22, 80); c.lineTo(-14, 58); c.lineTo(4, 74); c.lineTo(22, 60); c.lineTo(26, 82); c.lineTo(41, 90); c.lineTo(33, 116); c.lineTo(20, 98); c.lineTo(2, 104); c.lineTo(-18, 97); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#1a1730'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * 13, 117, 4, 7, 0, 0, 7); c.fill(); }
    c.fillStyle = '#8b2430'; c.beginPath(); c.ellipse(0, 133, 9, up ? 8 : 3, 0, 0, 7); c.fill();
    if (umbrella && i % 4 !== 3) { c.fillStyle = ['#e0453a', '#f2b92a', '#2f7be0', '#fff', '#36b37e', '#8d55c8', '#ffffff', '#fff'][i]; c.strokeStyle = '#1a1730'; c.lineWidth = 6; c.beginPath(); c.moveTo(-62, 66); c.quadraticCurveTo(0, -52, 62, 66); c.quadraticCurveTo(44, 50, 31, 66); c.quadraticCurveTo(15, 50, 0, 66); c.quadraticCurveTo(-15, 50, -31, 66); c.quadraticCurveTo(-44, 50, -62, 66); c.fill(); c.stroke(); }
    c.restore(); }
});
const fans: { p: THREE.Vector3; k: number; s: number }[] = [];
const stand = (len: number, tiers: number, at: (u: number, d: number) => [number, number], ry: number) => {
  for (let k = 0; k < tiers; k++) for (let i = 0; i < 9; i++) {
    const d = k * 11 + i * 0.95, y = 1.5 + k * 7.2 + i * 0.62, [x, z] = at(0, d); const b = solid(box(len, 1, 0.97), i % 2 ? 0x8fa0be : 0x9fb0cc, x, y - 0.5, z, { edge: false }); b.rotation.y = ry;
    for (let u = -len / 2 + 0.5; u < len / 2; u += 0.86) { if (rand() < 0.07 || Math.abs(u % 16) < 0.8) continue; const [fx, fz] = at(u + (rand() - 0.5) * 0.2, d); fans.push({ p: V(fx, y + 0.72 + rand() * 0.14, fz), k: (rand() * 8) | 0, s: 0.95 + rand() * 0.2 }); }
  }
  for (let k = 0; k < tiers; k++) { const [x, z] = at(0, k * 11 - 0.7); const f = solid(box(len, k ? 2.2 : 1.5, 0.4), k ? 0x20418f : 0x35508f, x, k ? k * 7.2 + 0.1 : 0.75, z); f.rotation.y = ry; }
  const [rx, rz] = at(0, tiers * 11 - 5); const top = tiers * 7.2 + 5.5; const roof = solid(box(len + 4, 0.7, 19), 0xe9eef8, rx, top, rz); roof.rotation.y = ry; const [ex, ez] = at(0, tiers * 11 - 14.6); const lip = solid(box(len + 4, 1.5, 0.5), 0x2458c4, ex, top - 0.1, ez); lip.rotation.y = ry;
  for (let u = -len / 2; u <= len / 2; u += 14) { const [cx, cz] = at(u, tiers * 11 - 1); solid(new THREE.CylinderGeometry(0.35, 0.35, top, 8), 0x5d6d92, cx, top / 2, cz, { edge: false }); const [tx, tz] = at(u, tiers * 11 - 14.4); const fl = solid(box(2.6, 1.7, 0.1), rand() < 0.5 ? 0x1f6fe5 : 0xffffff, tx + 1.3, top + 2.9, tz); void fl; solid(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 6), 0xf4f6fa, tx, top + 2, tz, { edge: false }); }
  const [bx, bz] = at(0, tiers * 11 + 1.5); const back = solid(box(len + 4, top, 1), 0x46557c, bx, top / 2, bz); back.rotation.y = ry;
};
stand(hx * 2 + 22, 2, (u, d) => [u, -hz - 8.5 - d], 0);
for (const s of [-1, 1]) stand(hz * 2 + 6, 1, (u, d) => [s * (hx + 10.5 + d), u - 3], -s * Math.PI / 2);
{ const g = new THREE.PlaneGeometry(1, 2), a = new THREE.InstancedBufferAttribute(new Float32Array(fans.length), 1); g.setAttribute('k', a); g.translate(0, 0, 0);
  const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ transparent: false, toneMapped: false, side: THREE.DoubleSide, uniforms: { t: { value: fanTex(w.rain > 0) }, ...env, uHaze: gu.uHaze, uHazeK: gu.uHazeK },
    vertexShader: `attribute float k; varying vec2 u; varying vec3 q; void main(){ u=vec2((uv.x+k)/8.,uv.y); vec4 c=viewMatrix*instanceMatrix*vec4(0.,0.,0.,1.); float s=length(instanceMatrix[0].xyz); q=(instanceMatrix*vec4(0.,position.y*.5,0.,1.)).xyz; c.xyz+=vec3(position.xy*s*vec2(1.,1.),0.); gl_Position=projectionMatrix*c; }`,
    fragmentShader: `uniform sampler2D t; uniform vec3 uShade,uWarm,uHaze; uniform float uHazeK; varying vec2 u; varying vec3 q; ${STAND} void main(){ vec4 c=texture2D(t,u); if(c.a<.5) discard; float back=smoothstep(-36.,-58.,q.z)*.35; float lit=(1.-standShade(q))*uSunOn*step(back,.17); vec3 o=mix(c.rgb*uShade*(.95-back),c.rgb*uWarm,lit); o=mix(o,uHaze,uHazeK*smoothstep(45.,190.,length(cameraPosition-q))); gl_FragColor=vec4(o,1.);
      #include <colorspace_fragment>
    }` }), fans.length);
  const M = new THREE.Matrix4(); fans.forEach((f, i) => { a.setX(i, f.k); m.setMatrixAt(i, M.makeScale(f.s, f.s, f.s).setPosition(f.p)); }); m.frustumCulled = false; scene.add(m); }
// boards, flags, banners
const ads = [['COPPA DEL CASO', '#0b3fae', '#fff'], ['GOLAZO COLA', '#f7c81e', '#161616'], ['TURBO GOMME', '#dc2430', '#fff'], ['RADIO CURVA', '#f7f8fb', '#0b3fae'], ['BAR DA GINO', '#17845a', '#fff']].map(([t, b, f]) => tex(1024, 160, (c) => { c.fillStyle = b; c.fillRect(0, 0, 1024, 160); const g = c.createLinearGradient(0, 0, 0, 160); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(10,10,60,.3)'); c.fillStyle = g; c.fillRect(0, 0, 1024, 160); c.fillStyle = f; c.font = 'italic 900 104px "Arial Black", Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 512, 86, 960); }));
const board = (x: number, z: number, ry: number, i: number) => { const m = solid(box(8, 1.15, 0.2), 0xffffff, x, 0.6, z, { cast: true, map: ads[i % 5] }); m.rotation.y = ry; if (w.snow > 0.9) { const s = solid(box(8, 0.16, 0.34), 0xffffff, x, 1.24, z, { edge: false }); s.rotation.y = ry; } };
for (let i = 0; i < 12; i++) board((i - 5.5) * 8, -hz - 5, 0, i);
for (const s of [-1, 1]) for (let i = 0; i < 7; i++) board(s * (hx + 5.6), (i - 3) * 8, -s * Math.PI / 2, i + 1);
const banner = (t: string, bg: string, fg: string, x: number, wd: number) => solid(new THREE.PlaneGeometry(wd, 1.7), 0xffffff, x, 7.4, -hz - 18.5, { edge: false, map: tex(1024, 128, (c) => { c.fillStyle = bg; c.fillRect(0, 0, 1024, 128); c.fillStyle = fg; c.font = '900 84px "Arial Black", Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 512, 68, 980); }) });
banner('FORZA AZZURRI', '#ffffff', '#1550c8', -18, 15); banner('CURVA IMPAZZITA', '#d7202f', '#ffe14a', 20, 17);
// goals
for (const s of [-1, 1]) { const x = s * hx, post = (g: THREE.BufferGeometry, a: number, b: number, c: number) => { const m = new THREE.Mesh(g, celMaterial(0xffffff, null, 'smooth')); m.position.set(a, b, c); m.castShadow = true; m.add(new THREE.Mesh(g, lineMaterial(0x333344, 0.8))); scene.add(m); return m; };
  for (const z of [-GOAL.hz, GOAL.hz]) post(new THREE.CylinderGeometry(0.08, 0.08, GOAL.h, 12), x, GOAL.h / 2, z);
  post(new THREE.CylinderGeometry(0.08, 0.08, GOAL.hz * 2 + 0.16, 12), x, GOAL.h, 0).rotation.x = Math.PI / 2;
  const net = tex(64, 64, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 5; c.strokeRect(0, 0, 64, 64); }); net.wrapS = net.wrapT = THREE.RepeatWrapping;
  const pn = (a: number, b: number) => { const t = net.clone(); t.repeat.set(a / 0.17, b / 0.17); t.needsUpdate = true; return new THREE.Mesh(new THREE.PlaneGeometry(a, b), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); };
  const sl = Math.hypot(GOAL.h, 1.1), bk = pn(GOAL.hz * 2, sl); bk.rotation.order = 'YXZ'; bk.rotation.y = -s * Math.PI / 2; bk.rotation.x = 0.42; bk.position.set(x + s * 1.55, GOAL.h / 2, 0); const tp = pn(1.1, GOAL.hz * 2); tp.rotation.x = Math.PI / 2; tp.position.set(x + s * 0.55, GOAL.h, 0); scene.add(bk, tp); for (const z of [-GOAL.hz, GOAL.hz]) { const e = pn(1.6, GOAL.h); e.position.set(x + s * 0.8, GOAL.h / 2, z); scene.add(e); } }
// floodlight masts and glows
const glowT = tex(256, 256, (c) => { const g = c.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.12, 'rgba(255,250,220,.85)'); g.addColorStop(0.4, 'rgba(255,240,200,.18)'); g.addColorStop(1, 'rgba(255,240,200,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); });
for (const x of [-52, 52]) { solid(new THREE.CylinderGeometry(0.5, 0.8, 34, 8), 0x6b7ba0, x, 17, -hz - 9, { edge: false }); solid(box(8, 4.5, 0.6), 0xdde6f5, x, 35, -hz - 9);
  if (w.lights) for (let i = 0; i < 8; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: w.lights })); s.scale.setScalar(i ? 4 : 30); s.position.set(x + (i ? (i % 4 - 1.5) * 1.9 : 0), 35 + (i ? (i > 4 ? 1 : -1) : 0), -hz - 8); scene.add(s); } }

// ------------------------------------------------------------------ players, from a real simulated match
const m = new Match({ human: [false, false], seed: +(Q.get('seed') ?? 11) });
const squad = new Squad('toon');
const figs = m.players.map((p) => new Figure(p, p.gk ? KITS[p.team].gk : KITS[p.team].kit, squad));
const medicKit = { shirt: 0xff8a1e, shorts: 0x263257, socks: 0xffffff, trim: 0xffffff };
const med = [0, 1].map((i) => { const p: any = { ...m.players[5 + i * 3], id: 40 + i, num: 1 + i * 4, team: i, gk: false, act: { kind: 'none', t: 0, dur: 0, contact: 0, x: 0, y: 0, z: 0 }, tired: 0, spent: 0, touchT: 9 }; const f = new Figure(p, medicKit, squad); (f as any).carry = i ? 1 : -1; return { p, f }; });
squad.build(); scene.add(squad.group); for (const f of [...figs, ...med.map((q) => q.f)]) scene.add(f.root);
const fx = new Effects(); scene.add(fx.group);
const ball = ballMesh(0.13); scene.add(ball);
{ const mat = (ball.material as any), map = mat.map; const cm = celMaterial(w.snow ? 0xff7a14 : 0xffffff, map ?? null, 'smooth'); ball.material = cm; ball.castShadow = true; ball.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), lineMaterial(0x222222, 1))); }
const steps = figs.map(() => ({ x: 0, z: 0, s: 1 }));
const print = (x: number, z: number, a: number, s: number) => { tctx.save(); tctx.translate(x - Math.sin(a) * 0.13 * s, z + Math.cos(a) * 0.13 * s); tctx.rotate(a); tctx.fillStyle = '#0f0'; tctx.globalCompositeOperation = 'lighter'; tctx.beginPath(); tctx.ellipse(-0.03, 0.03, 0.21, 0.12, 0, 0, 7); tctx.fill(); tctx.fillStyle = '#f00'; tctx.beginPath(); tctx.ellipse(0.03, 0, 0.12, 0.062, 0, 0, 7); tctx.ellipse(-0.12, 0, 0.055, 0.05, 0, 0, 7); tctx.fill(); tctx.restore(); };
const pose = (dt: number) => { figs.forEach((f, i) => { const p = m.players[i]; f.pose(p, p.x, p.y, p.z, p.facing, m.ball.p, p.act.t, dt, false, false); }); };
const frames = +(Q.get('f') ?? 900);
for (let i = 0; i < frames; i++) { m.step(); m.events.length = 0; if (i % 2 === 0 && i > frames - 700) pose(1 / 60); if (i > frames - 2400) m.players.forEach((p, k) => { const q = steps[k]; if (Math.hypot(p.x - q.x, p.z - q.z) > 0.72) { q.x = p.x; q.z = p.z; q.s *= -1; if (w.snow || w.mud) print(p.x, p.z, Math.atan2(p.vz, p.vx), q.s); } }); }
(window as any).M = m;

// ------------------------------------------------------------------ birds
function bird(dead = false) {
  const g = new THREE.Group(), part = (geo: THREE.BufferGeometry, c: number, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(geo, celMaterial(c, null, 'smooth')); q.position.set(x, y, z); q.castShadow = true; q.add(new THREE.Mesh(geo, lineMaterial(0x222233, 0.75))); g.add(q); return q; };
  const body = new THREE.SphereGeometry(0.17, 16, 12); body.scale(1.5, 1, 1); part(body, 0x3f7fe0); const belly = new THREE.SphereGeometry(0.15, 14, 10); belly.scale(1.35, 0.9, 0.96); part(belly, 0xfff3dc, 0.03, -0.045, 0);
  part(new THREE.SphereGeometry(0.14, 16, 12), 0x3f7fe0, 0.25, 0.11, 0); const bk = new THREE.ConeGeometry(0.045, 0.14, 8); bk.rotateZ(-Math.PI / 2); part(bk, 0xffa31a, 0.42, 0.1, 0);
  for (const s of [-1, 1]) { if (dead) { for (const a of [-1, 1]) { const e = part(box(0.085, 0.02, 0.03), 0x111111, 0.362, 0.125, s * 0.068); e.rotation.order = 'YXZ'; e.rotation.y = Math.PI / 2 - s * 0.5; e.rotation.z = a * 0.8; } } else { part(new THREE.SphereGeometry(0.042, 10, 8), 0xffffff, 0.335, 0.15, s * 0.075); part(new THREE.SphereGeometry(0.024, 8, 6), 0x111111, 0.365, 0.152, s * 0.088); } }
  const tail = new THREE.ConeGeometry(0.1, 0.3, 4); tail.rotateZ(Math.PI / 2); tail.scale(1, 0.3, 1); part(tail, 0x2a5ab0, -0.34, 0.03, 0);
  const wg = new THREE.ConeGeometry(0.16, 0.62, 5); wg.rotateX(Math.PI / 2); wg.scale(1.1, 0.2, 1); g.userData.wings = [-1, 1].map((s) => { const h = new THREE.Group(); h.position.set(-0.02, 0.07, s * 0.1); const q = part(wg, 0x2f66c4); g.remove(q); q.position.set(0, 0, s * 0.3); if (s < 0) q.rotation.y = Math.PI; h.add(q); g.add(h); return h; });
  if (dead) { const bd = new THREE.TorusGeometry(0.112, 0.028, 8, 18); part(bd, 0xffffff, 0.235, 0.205, 0).rotation.x = Math.PI / 2 - 0.12; for (const s of [-1, 1]) part(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5), 0xffa31a, -0.06, -0.24, s * 0.06); }
  return g;
}
const flap = (b: THREE.Group, a: number) => b.userData.wings.forEach((h: THREE.Group, i: number) => { h.rotation.x = (i ? -1 : 1) * a; });
const feathers = (x: number, y: number, z: number, n: number) => { const g = new THREE.SphereGeometry(0.09, 8, 6); g.scale(1.6, 0.18, 0.6); for (let i = 0; i < n; i++) { const q = new THREE.Mesh(g, celMaterial(i % 3 ? 0x3f7fe0 : 0xfff3dc, null, 'smooth')); q.add(new THREE.Mesh(g, lineMaterial(0x222233, 0.6))); q.position.set(x + (rand() - 0.5) * 1.8, y + (rand() - 0.6) * 1.5, z + (rand() - 0.5) * 1.5); q.rotation.set(rand() * 6, rand() * 6, rand() * 6); scene.add(q); } };

// ------------------------------------------------------------------ shots
const view = Q.get('v') ?? 'gioco'; let look = V(0, 0, 0);
const o = m.owner >= 0 ? m.players[m.owner] : null, bx = m.ball.p.x, bzz = m.ball.p.z; void o;
ball.position.set(m.ball.p.x, m.ball.p.y, m.ball.p.z); ball.rotation.set(1, 2, 0.4);
if (view === 'gioco') { cam.fov = 34; cam.position.set(bx * 0.86 + 1, 17.5, bzz * 0.5 + 25); look = V(bx * 0.86 + 1, 0.6, bzz * 0.5 - 3.5); }
if (view === 'eroe') { const ox = +(Q.get('ox') ?? 0), oz = +(Q.get('oz') ?? 0); const d = +(Q.get('d') ?? 0); const a = +(Q.get('a') ?? 0.5); cam.fov = 36; cam.position.set(bx + ox + Math.sin(a) * (7 + d), +(Q.get('h') ?? 1.5), bzz + oz + Math.cos(a) * (7 + d)); look = V(bx + ox, +(Q.get('ly') ?? 1.25), bzz + oz); }
if (view === 'barella') {
  const X = bx, Z = bzz + 5; // the medics cross in front of the play
  for (const q of m.players) if (Math.hypot(q.x - X, q.z - Z) < 3) { q.z -= 4.5; }
  pose(0.2);
  med.forEach(({ p, f }, i) => { p.x = X + (i ? -1 : 1) * 1.12; p.z = Z; p.vx = 3.4; p.vz = 0; for (let k = 0; k < 24 + i * 3; k++) f.pose(p, p.x, 0, p.z, 0, { x: X + 6, y: 1, z: Z + 2 } as any, 0, 1 / 60, false, false); });
  for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(0.035, 0.035, 2.7, 8); const b = solid(g, 0xc98a4a, X, 0.78, Z + s * 0.33, { cast: true, edge: false }); b.rotation.z = Math.PI / 2; b.add(new THREE.Mesh(g, lineMaterial(0x222222, 0.8))); }
  const cl = box(1.35, 0.05, 0.6), cm = solid(cl, 0xffffff, X, 0.76, Z, { cast: true }); cm.add(new THREE.Mesh(cl, lineMaterial(0x222222, 0.9)));
  const b = bird(true); b.scale.setScalar(1.35); b.position.set(X - 0.1, 1.05, Z + 0.02); b.rotation.order = 'YXZ'; b.rotation.set(0, -1.12, 0.2); scene.add(b); flap(b, -0.55); const bl = box(0.62, 0.12, 0.62), bm = solid(bl, 0x4fb3a5, X - 0.32, 0.84, Z, { cast: true }); void bm;
  for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.5; fx.add('star', X + 0.1 + Math.cos(a) * 0.4, 1.78 + Math.sin(a) * 0.07, Z + 0.25 + Math.sin(a) * 0.3, { size: 0.26, life: 9, color: 0xffe14a }); }
  feathers(X - 0.4, 1.3, Z, 5); cam.fov = 34; cam.position.set(X + 0.9, 2.15, Z + 4.7); look = V(X + 0.05, 1.08, Z);
}
const fogK = 0; void fogK;
const flock = +(Q.get('birds') ?? 0);
if (flock) { const dirc = look.clone().sub(cam.position).normalize(); const right = V(1, 0, 0);
  for (let i = 0; i < flock; i++) { const b = bird(); const t = view === 'gioco' ? 13 + rand() * 7 : 13 + rand() * 12; const p = cam.position.clone().addScaledVector(dirc, t).addScaledVector(right, (rand() - 0.5) * t * 0.95); p.y = view === 'gioco' ? Math.max(4, p.y + (rand() - 0.3) * 5) : 3.6 + rand() * 3; b.position.copy(p); b.rotation.y = 0.4 + (rand() - 0.5) * 0.5; flap(b, (rand() - 0.4) * 1.5); b.scale.setScalar(view === 'gioco' ? 0.85 : 1.1); scene.add(b); } }
if (Q.get('hit')) { // the ball in the air meets a bird
  const p = V(look.x + +(Q.get('hitx') ?? 2), +(Q.get('hity') ?? 5), look.z + +(Q.get('hitz') ?? 0)); ball.position.copy(p); ball.scale.setScalar(1.15); const b = bird(true); b.scale.setScalar(1.7); b.position.copy(p).add(V(0.46, 0.1, 0.05)); b.rotation.set(0.6, 2.6, 0.7); flap(b, 1.1); scene.add(b); feathers(p.x + 0.5, p.y, p.z, 11); fx.add('star', p.x + 0.18, p.y, p.z - 0.4, { size: 2.6, life: 9, color: 0xffc21f }); }
if (view !== 'barella') med.forEach(({ f }) => { f.root.position.y = -50; f.root.updateMatrixWorld(true); });
cam.lookAt(look); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);

// breath and splashes under the boots
m.players.forEach((p) => { const s = Math.hypot(p.vx, p.vz); if (s < 3) { if (w.snow) fx.add('breath', p.x + Math.cos(p.facing) * 0.45, 1.66, p.z + Math.sin(p.facing) * 0.45, { size: 0.3, life: 1 }); return; }
  const c = w.mud ? 0x5a3418 : w.rain ? 0xd8ecff : w.snow ? 0xffffff : 0; if (!c) return; const dx = p.vx / s, dz = p.vz / s;
  for (let i = 0; i < 9; i++) { const a = (rand() - 0.5) * 2.4; fx.add(w.snow ? 'dust' : 'drop', p.x - dx * (0.1 + rand() * 0.8), 0.1 + rand() * 0.55, p.z - dz * (0.1 + rand() * 0.8), { v: [-dx * 2 + dz * a, 1.6 + rand() * 2, -dz * 2 - dx * a], size: w.snow ? 0.12 + rand() * 0.2 : 0.09 + rand() * 0.07, len: 0.2, life: 1, color: c }); } });
squad.flush(); fx.update(0.03, 0.01, cam, ball.position, 0, false);
dl.target.position.set(bx, 0, bzz); dl.position.copy(dl.target.position).addScaledVector(key, 70);

// falling things, between camera and pitch
if (w.rain || w.snow > 0.9) { const n = w.rain ? 620 : 1300, g = w.rain ? new THREE.PlaneGeometry(0.008, 1) : new THREE.CircleGeometry(0.036, 14);
  const q = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: w.rain ? 0xdcecff : 0xffffff, transparent: true, opacity: w.rain ? 0.34 : 0.95, depthWrite: false, toneMapped: false }), n), M = new THREE.Matrix4(), cq = cam.quaternion.clone(), tilt = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), w.rain ? -0.16 : 0), inv = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const t = (w.rain ? 2.5 : 6) + rand() ** 0.7 * 26; inv.set((rand() - 0.5) * 2, (rand() - 0.5) * 2, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(t).add(cam.position); if (inv.y < 0.1) continue; const s = w.rain ? 0.6 + rand() * 0.8 : 0.45 + rand() ** 3 * 1.5; M.compose(inv, cq.clone().multiply(tilt), V(w.rain ? 0.6 + t * 0.045 : s, s, 1)); q.setMatrixAt(i, M); }
  q.frustumCulled = false; q.name = 'fall'; q.renderOrder = 8; scene.add(q);
  if (w.rain) { const sp = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.012, 0.085), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }), 2700); let k = 0; for (let i = 0; i < 900; i++) { const x = look.x + (rand() - 0.5) * 34, z = look.z + (rand() - 0.5) * 26; for (let j = -1; j < 2; j++) { M.compose(V(x + j * 0.04, 0.05 - Math.abs(j) * 0.012, z), cq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -j * 0.55)), V(1, 1 - Math.abs(j) * 0.3, 1)); sp.setMatrixAt(k++, M); } } sp.frustumCulled = false; scene.add(sp); } }

// final glaze: sun haze from the light side, cool corners
const gl = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { sx: { value: Math.sign(sun.x) }, on: { value: w.on }, warm: { value: C(w.rim) }, cool: { value: C(w.snow > 0.9 ? 0x6f8fc4 : 0x141c4a) } },
  vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `uniform float sx,on; uniform vec3 warm,cool; varying vec2 p; ${NOISE} void main(){ vec2 s=vec2(sx*1.15,1.25); vec2 d=p-s; float r=length(d),a=atan(d.y,d.x); float ray=smoothstep(.42,.75,vn(vec2(a*11.,2.)))*.5+smoothstep(.5,.8,vn(vec2(a*27.,7.)))*.25; float glow=on*(exp(-r*1.5)*.55+ray*exp(-r*.95)*.34); float v=smoothstep(.95,1.75,length(p*vec2(1.,.95)))*.42; float A=glow+v*(1.-glow); gl_FragColor=vec4((warm*glow+cool*v*(1.-glow))/max(A,1e-3),A);
    #include <colorspace_fragment>
  }` })); gl.frustumCulled = false; gl.renderOrder = 50; scene.add(gl);

// planar reflection, then the picture
const v2 = cam.clone(); v2.position.set(cam.position.x, -cam.position.y, cam.position.z); v2.up.set(0, -1, 0); v2.lookAt(look.x, -look.y, look.z); v2.updateMatrixWorld(true); v2.projectionMatrix.copy(cam.projectionMatrix);
gu.uTM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v2.projectionMatrix).multiply(v2.matrixWorldInverse);
gl.visible = false; const fall = scene.getObjectByName('fall'); if (fall) fall.visible = false; ground.visible = false;
if (w.wet || w.ice) { mirror.texture.colorSpace = THREE.NoColorSpace; r.setRenderTarget(mirror); r.render(scene, v2); r.setRenderTarget(null); }
gl.visible = true; ground.visible = true; if (fall) fall.visible = true;
r.render(scene, cam); document.title = 'ok';
