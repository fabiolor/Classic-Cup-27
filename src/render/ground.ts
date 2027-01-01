import * as THREE from 'three';
import { PITCH } from '../sim/constants';
import { MAP, WEATHER, Weather } from '../sim/weather';
import { NOISE, SHADE, sun } from './light';

const { hx, hz } = PITCH, mx = hx + 6, mz = hz + 6;
const DRY = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGFormat, THREE.HalfFloatType);

/** How the weather looks: shared by the grass, the crowd and whatever falls from the sky. */
export const wet = {
  uRain: { value: 0 }, uWet: { value: 0 }, uMud: { value: 0 }, uIce: { value: 0 }, uSnow: { value: 0 }, uT: { value: 0 },
  uMap: { value: DRY as THREE.Texture }, uTracks: { value: null as THREE.Texture | null }, uMirror: { value: null as THREE.Texture | null }, uTM: { value: new THREE.Matrix4() },
  uSheet: { value: null as THREE.Texture | null },
};

/** The very map the ball rolls on, as a texture. */
export function layGround(w: Weather) {
  if (wet.uMap.value !== DRY) wet.uMap.value.dispose();
  wet.uMap.value = DRY;
  if (!w.map) return;
  const d = Uint16Array.from(w.map, (v) => THREE.DataUtils.toHalfFloat(v));
  const t = new THREE.DataTexture(d, MAP.w, MAP.h, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  wet.uMap.value = t;
}

const f = (v: number) => v.toFixed(4);

/** Ice and its cracks cost more than all the rest of the pitch: painted once, and only for a match that freezes. */
const ICE_PX = 40; // pixels per metre
let sheet: THREE.WebGLRenderTarget | null = null;
export function paintIce(r: THREE.WebGLRenderer, on: boolean) {
  if (!on) { sheet?.dispose(); sheet = null; wet.uSheet.value = null; return; }
  if (sheet) return;
  sheet = new THREE.WebGLRenderTarget(mx * 2 * ICE_PX, mz * 2 * ICE_PX, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace, anisotropy: 8, depthBuffer: false });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    toneMapped: false, depthTest: false, blending: THREE.NoBlending, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: /* glsl */ `varying vec2 u; ${NOISE}
      void main(){ vec2 p=vec2(u.x*${mx * 2}.-${mx}.,(1.-u.y)*${mz * 2}.-${mz}.);
          vec2 cg=p*.62, ci=floor(cg), cf=fract(cg); float d1=9.,d2=9.; float wob=.12*vn(p*3.); for(int a=-1;a<2;a++)for(int b=-1;b<2;b++){ vec2 o=vec2(a,b),pt=o+h22(ci+o)-cf; float e=length(pt+wob); if(e<d1){d2=d1;d1=e;}else if(e<d2)d2=e; }
          float crack=1.-smoothstep(.015,.05,d2-d1); vec3 ic=mix(vec3(.30,.62,.82),vec3(.70,.90,.98),q3(clamp(fbm(p*1.2)*1.2,0.,1.)));
          ic=mix(ic,vec3(1.),crack*.8); ic=mix(ic,vec3(.95,.99,1.),step(.93,fract((p.x+p.y*.6)*.35+.2*vn(p)))*.35);
          gl_FragColor=vec4(ic,1.); }`,
  }));
  q.frustumCulled = false;
  r.setRenderTarget(sheet); r.render(q, new THREE.Camera()); r.setRenderTarget(null);
  q.geometry.dispose(); q.material.dispose();
  wet.uSheet.value = sheet.texture;
}

/** `turf`: the painted grass, with the lines in the alpha channel. */
export function GROUND(turf: THREE.Texture) {
  // Lambert only to borrow the shadow map; the actual colour is painted below.
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, sun, wet, { uTurf: { value: turf } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gp; varying vec4 mp; uniform mat4 uTM;').replace('#include <project_vertex>', '#include <project_vertex>\n gp=(modelMatrix*vec4(position,1.)).xyz; mp=uTM*vec4(gp,1.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      varying vec3 gp; varying vec4 mp; uniform sampler2D uTurf,uMap,uTracks,uMirror,uSheet; uniform float uRain,uWet,uMud,uIce,uSnow,uT; ${NOISE} ${SHADE}
      // Rings where the drops land, each cell on its own clock.
      vec2 ripples(vec2 p){ vec2 o=vec2(0.); for(int k=0;k<2;k++){ vec2 g=p*(1.6+float(k)*.9)+float(k)*5.; vec2 i=floor(g); float t=uT*1.5+h21(i+3.), n=floor(t), u=t-n;
        vec2 h=h22(i+n*3.7)-.5, d=fract(g)-.5-h*.5; float r=length(d), ring=exp(-pow((r-u*.42)*26.,2.))*(1.-u); o+=d/max(r,.01)*ring*step(.25,h21(i+n+9.)); } return o; }`)
      .replace('#include <opaque_fragment>', /* glsl */ `
      vec2 p=gp.xz, uv=vec2((p.x+${mx}.)/${mx * 2}.,1.-(p.y+${mz}.)/${mz * 2}.); bool inside=abs(p.x)<${mx}.&&abs(p.y)<${mz}.;
      float far=length(cameraPosition-gp), near=clamp(1.-far/60.,0.,1.), close=clamp(1.-far/16.,0.,1.);
      vec4 tx=texture2D(uTurf,uv); vec3 turf=tx.rgb; float ln=inside?tx.a:0.;
      float cast_=smoothstep(.35,.5,reflectedLight.directDiffuse.r*3.1416/max(uKey.y,.05));
      float open=1.-standShade(gp+vec3(0.,.01,0.)), lit=cast_*open, blade=vn(vec2(p.x*34.,p.y*9.));
      vec3 alb=turf*(1.+(step(.74,blade)*.30-step(blade,.22)*.22)*near);
      // Up close, behind the shooter, single tufts appear.
      if(close>0.&&uSnow<.5){ vec2 g=p*vec2(15.,11.), i=floor(g), f=fract(g)-.5; float h=h21(i); f+=vec2(h-.5,fract(h*7.3)-.5)*.5;
        float tuft=step(abs(f.x+f.y*(h-.5)*.8),.10*(.45-f.y))*step(abs(f.y),.42)*step(.45,h); alb*=1.+tuft*(h>.75?.55:-.32)*close; }
      vec3 lineC=vec3(.95,.97,.93); float lineK=ln*.95, water=0., ice=0., gloss=0., shore=0., rim=0.; vec2 rip=vec2(0.);
      vec4 tr=vec4(0.); if(inside&&uMud+uSnow>0.) tr=texture2D(uTracks,uv);
      if(uWet+uMud+uIce>0.){
        // Same map and same thresholds as the simulation: the ball stops where the water is drawn.
        vec2 m=inside?texture2D(uMap,(vec2(p.x+${f(MAP.hx)},p.y+${f(MAP.hz)})/${f(MAP.cell)}+.5)/vec2(${MAP.w}.,${MAP.h}.)).rg:vec2(0.);
        float damp=max(uWet,uMud*.35); alb*=mix(1.,.70,damp); gloss=.30*uWet;
        if(uMud>0.){ float th=1.-${f(WEATHER.mud)}*uMud, mk=smoothstep(th,th+.02,m.g), mt=q3(clamp(fbm(p*2.3)*.8+vn(vec2(p.x*9.,p.y*4.))*.35-tr.r*.45,0.,1.));
          vec3 md=mix(vec3(.085,.040,.016),vec3(.34,.185,.075),mt); md*=1.+.22*step(.78,vn(p*16.)); md+=tr.g*(1.-tr.r)*.06;
          alb=mix(alb,md,mk); alb=mix(alb,vec3(.05,.022,.01),smoothstep(th-.02,th,m.g)*(1.-smoothstep(th+.02,th+.04,m.g))*.7*uMud);
          lineK*=1.-mk*.72; gloss=max(gloss,mk*.34); rip=vec2(fbm(p*3.)-.5)*.05; }
        if(uWet>0.){ float th=1.-${f(WEATHER.puddles)}*uWet; water=smoothstep(th,th+.004,m.r); shore=smoothstep(th-.018,th,m.r)*(1.-water); rim=water*(1.-smoothstep(th+.004,th+.012,m.r));
          rip=mix(rip,ripples(p)*.10*uRain+vec2(fbm(p*5.+uT*.2)-.5)*.02,water); }
        if(uIce>0.){ float th=1.-${f(WEATHER.ice)}*uIce; ice=smoothstep(th,th+.006,m.r); alb=mix(alb,mix(alb,vec3(.62,.74,.80),.45),uIce); // frosted grass around it
          vec3 ic=inside?texture2D(uSheet,uv).rgb:vec3(.7,.9,.98);
          alb=mix(alb,ic,ice); lineK=mix(lineK,ln*.6,ice); rip=mix(rip,vec2(vn(p*2.)-.5)*.02,ice); water*=1.-ice; shore*=1.-ice; }
      }
      if(uSnow>0.){ float d=fbm(p*.5)*.6+vn(p*4.)*.25, mow=step(.5,fract((p.x+${hx}.)/8.)); vec3 sn=mix(vec3(.60,.70,.90),vec3(.93,.96,1.),q3(clamp(d*1.3+mow*.12,0.,1.)));
        sn=mix(sn,vec3(.40,.52,.76),tr.r*.85); sn+=tr.g*(1.-tr.r)*.12; sn+=step(.985,h21(floor(p*26.)))*.4*near;
        alb=mix(alb,sn,uSnow); lineC=mix(lineC,vec3(.05,.16,.62),uSnow); lineK=ln*.85; }
      alb=mix(alb,lineC,lineK*(1.-water));
      if(!inside){ alb=mix(vec3(.50,.13,.07),vec3(.62,.19,.10),q3(vn(p*vec2(1.,3.)))); alb*=1.-.3*uWet; alb=mix(alb,vec3(.80,.87,.98),uSnow); gloss=.5*uWet; }
      vec3 o=mix(alb*uShade*vec3(1.05,1.12,1.10)*mix(.72,1.,cast_),alb*uWarm*1.12,lit);
      o*=1.-shore*.45;
      if(gloss+water+ice>0.){
        vec3 v=normalize(cameraPosition-gp), rf=texture2D(uMirror,mp.xy/mp.w+rip*vec2(1.,1.6)).rgb; float fr=.42+.58*pow(1.-v.y,2.);
        vec3 wc=mix(vec3(.05,.085,.10),rf,fr*.95)+length(rip)*uRain*2.2*vec3(.35,.42,.5);
        o=mix(o,rf,gloss*.6*fr*(1.-water)*(1.-ice)*(.45+.55*blade)); o=mix(o,wc,water); o=mix(o,vec3(.75,.85,.92),rim*.5);
        o=mix(o,mix(o,rf,.48*fr)+pow(max(dot(reflect(-uSun,vec3(0.,1.,0.)),v),0.),70.)*vec3(1.,.9,.7)*open*(1.-uGrey),ice);
      }
      outgoingLight=mix(o,uHaze,uHazeK*smoothstep(45.,190.,far));
      #include <opaque_fragment>`);
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(420, 320), mat);
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------- reflections

/** The scene seen from below the grass, for puddles and ice. Drawn only when there is something to reflect it. */
export class Mirror {
  private rt = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 2 });
  private cam = new THREE.PerspectiveCamera();
  constructor() { wet.uMirror.value = this.rt.texture; }
  resize(w: number, h: number) { this.rt.setSize(Math.ceil(w * 0.5), Math.ceil(h * 0.5)); }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera, look: THREE.Vector3, hide: THREE.Object3D[]) {
    const c = this.cam, seen = hide.map((o) => o.visible);
    c.position.set(eye.position.x, -eye.position.y, eye.position.z); c.up.set(0, -1, 0); c.lookAt(look.x, -look.y, look.z); c.updateMatrixWorld(true);
    c.projectionMatrix.copy(eye.projectionMatrix); c.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
    wet.uTM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    hide.forEach((o) => { o.visible = false; });
    const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; // the last shadow map will do
    r.setRenderTarget(this.rt); r.render(scene, c); r.setRenderTarget(null);
    r.shadowMap.autoUpdate = auto; hide.forEach((o, i) => { o.visible = seen[i]; });
  }
}

// ---------------------------------------------------------------- footprints

/** Boots and ball leave marks in snow and mud. They add up in a texture as large as the pitch and slowly fill in. */
const PX = 32, MARKS = 96, FADE = 2.5; // pixels per metre; marks per batch; seconds between two dustings
export class Tracks {
  private rt: THREE.WebGLRenderTarget | null = null;
  private cam = new THREE.OrthographicCamera(-mx, mx, mz, -mz, -1, 1);
  private scene = new THREE.Scene(); private mesh: THREE.InstancedMesh; private veil: THREE.Mesh;
  private n = 0; private m = new THREE.Matrix4(); private age = 0; private dirty = false;

  constructor() {
    const mat = new THREE.ShaderMaterial({
      toneMapped: false, depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'varying vec2 q; varying float k; void main(){ q=position.xy*2.; k=instanceColor.r; gl_Position=projectionMatrix*instanceMatrix*vec4(position,1.); }',
      // red: how deep; green: the rim pushed up around it. A sole and a heel, or a round dent.
      fragmentShader: `varying vec2 q; varying float k; float e(vec2 p,vec2 r){ return length(p/r); }
        void main(){ float deep=k>.5?1.:.42, d=k>.5?min(e(q-vec2(.18,0.),vec2(.52,.55)),e(q+vec2(.58,0.),vec2(.26,.46))):length(q)/.62;
          gl_FragColor=vec4(deep*(1.-smoothstep(k>.5?.82:.3,1.08,d)),deep*(1.-smoothstep(1.,1.5,d)),0.,1.); }`,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MARKS); this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 3), 3);
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(mx * 2, mz * 2), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.03, depthTest: false, toneMapped: false }));
    this.scene.add(this.veil, this.mesh);
  }
  /** Fresh snow. The texture exists only for matches that need it. */
  reset(on: boolean) {
    this.n = 0; this.age = 0; this.dirty = on;
    if (!on) { this.rt?.dispose(); this.rt = null; wet.uTracks.value = null; return; }
    this.rt ??= new THREE.WebGLRenderTarget(mx * 2 * PX, mz * 2 * PX, { depthBuffer: false, anisotropy: 4 });
    wet.uTracks.value = this.rt.texture;
  }
  add(x: number, z: number, angle: number, size: number, boot: boolean) {
    if (!this.rt || this.n >= MARKS) return;
    const c = Math.cos(angle) * size, s = Math.sin(angle) * size, w = boot ? 0.5 : 1;
    this.m.set(c, s * w, 0, x, -s, c * w, 0, -z, 0, 0, 1, 0, 0, 0, 0, 1); this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.instanceColor!.setX(this.n++, boot ? 1 : 0);
  }
  flush(r: THREE.WebGLRenderer, dt: number) {
    if (!this.rt) return;
    this.age += dt; this.veil.visible = this.age > FADE; if (this.veil.visible) this.age = 0;
    if (!this.n && !this.veil.visible && !this.dirty) return;
    this.mesh.count = this.n; this.n = 0; this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
    const auto = r.autoClear, shadows = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt); if (this.dirty) { r.clear(); this.dirty = false; }
    r.render(this.scene, this.cam); r.setRenderTarget(null); r.autoClear = auto; r.shadowMap.autoUpdate = shadows;
  }
}

// ---------------------------------------------------------------- what falls

/** Rain, the crowns it raises on the ground, and snow: all worked out on the GPU inside a box that follows the camera. */
export class Fall {
  group = new THREE.Group();
  private u = { uAt: { value: new THREE.Vector3() }, uT: wet.uT, uRain: wet.uRain, uSnow: wet.uSnow };
  private rain: THREE.Mesh; private drops: THREE.Mesh; private snow: THREE.Mesh;
  constructor() {
    const make = (n: number, vertex: string, fragment: string) => {
      const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.attributes = { ...q.attributes }; g.instanceCount = n;
      g.setAttribute('h', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 4 }, Math.random), 4));
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, uniforms: this.u,
        vertexShader: `attribute vec4 h; uniform vec3 uAt; uniform float uT,uRain,uSnow; varying vec2 q; varying float a;
          vec3 box(vec3 b, vec3 move){ return vec3(uAt.x-b.x*.5,0.,uAt.z-b.z*.5)+mod(h.xyz*b+move-vec3(uAt.x,0.,uAt.z),b); } // wraps round, so that moving the camera does not drag it along
          void main(){ q=position.xy*2.; ${vertex} }`,
        fragmentShader: `varying vec2 q; varying float a; void main(){ ${fragment}\n #include <colorspace_fragment>\n }` }));
      m.frustumCulled = false; m.renderOrder = 8; this.group.add(m);
      return m;
    };
    this.rain = make(1500, `vec3 v=vec3(-3.2,-24.,0.), w=box(vec3(56.,22.,52.),v*uT*(.9+.2*h.w)); float len=.55+.5*h.w;
      vec4 c=viewMatrix*vec4(w,1.); vec2 d=normalize((viewMatrix*vec4(v,0.)).xy+vec2(1e-4)); float wide=max(.012,-c.z*.0013);
      c.xy+=d*position.y*len+vec2(-d.y,d.x)*position.x*wide; a=.62*step(h.w,uRain); gl_Position=projectionMatrix*c;`, 'if(a<=0.) discard; gl_FragColor=vec4(.80,.88,1.,a*(1.-q.y*q.y));');
    // Crowns: two flecks jumping apart.
    this.drops = make(700, `float t=uT*2.6+h.w, n=floor(t), u=fract(t); vec2 r=fract(h.xz+n*vec2(.6180,.7548)); vec3 b=vec3(56.,0.,52.); vec3 w=vec3(uAt.x-28.,.02,uAt.z-26.)+mod(vec3(r.x*b.x,0.,r.y*b.z)-vec3(uAt.x,0.,uAt.z),vec3(b.x,1.,b.z))*vec3(1.,0.,1.);
      vec4 c=viewMatrix*vec4(w,1.); c.xy+=(position.xy+vec2(0.,.5))*vec2(.10+.16*u,.10*(1.-u)+.015); a=.75*(1.-u)*step(h.w,uRain); gl_Position=projectionMatrix*c;`,
      'if(a<=0.) discard; float x=abs(q.x), y=q.y*.5+.5; if(abs(x-.35-.5*y)>.16) discard; gl_FragColor=vec4(.93,.97,1.,a);');
    this.snow = make(2200, `vec3 w=box(vec3(56.,20.,52.),vec3(-1.1,-2.3-1.1*h.w,.3)*uT); w.x+=sin(uT*1.3+h.w*40.)*.35; w.z+=cos(uT*1.1+h.x*50.)*.3;
      vec4 c=viewMatrix*vec4(w,1.); c.xy+=position.xy*(.05+.09*h.w*h.w*h.w)*max(1.,-c.z*.03); a=.95*step(h.y,uSnow); gl_Position=projectionMatrix*c;`, 'if(a<=0.||dot(q,q)>1.) discard; gl_FragColor=vec4(1.,1.,1.,a);');
  }
  update(at: THREE.Vector3) { this.u.uAt.value.copy(at); this.rain.visible = this.drops.visible = wet.uRain.value > 0; this.snow.visible = wet.uSnow.value > 0; }
}
