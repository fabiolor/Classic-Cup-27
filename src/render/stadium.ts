import { LETTERS, icon } from '../art';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CIRCLE, AREA, GOAL, PITCH } from '../sim/constants';
import { NOISE, SHADE, sky, sun } from './light';
import { GROUND, wet } from './ground';
import { celMaterial, lineMaterial } from './toon';

const { hx, hz } = PITCH, mx = hx + 6, mz = hz + 6;
const INK = '#1a1730';
const FINE = 60; // pixels per metre of painted turf

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Pitch markings, white on black. */
const markings = () => canvasTex(mx * 2 * FINE, mz * 2 * FINE, (c) => {
  c.fillStyle = '#000'; c.fillRect(0, 0, 9999, 9999);
  c.scale(FINE, FINE); c.translate(mx, mz);
  c.strokeStyle = c.fillStyle = '#fff'; c.lineWidth = 0.14;
  c.strokeRect(-hx, -hz, hx * 2, hz * 2);
  c.beginPath(); c.moveTo(0, -hz); c.lineTo(0, hz); c.stroke();
  c.beginPath(); c.arc(0, 0, CIRCLE, 0, 7); c.stroke();
  for (const x of [0, hx - AREA.spot, AREA.spot - hx]) { c.beginPath(); c.arc(x, 0, 0.15, 0, 7); c.fill(); }
  for (const s of [-1, 1]) {
    c.strokeRect(s > 0 ? hx - AREA.depth : -hx, -AREA.hz, AREA.depth, AREA.hz * 2);
    c.strokeRect(s > 0 ? hx - AREA.small : -hx, -8.5, AREA.small, 17);
    const a = Math.acos((AREA.depth - AREA.spot) / 5);
    c.beginPath(); c.arc(s * (hx - AREA.spot), 0, 5, s > 0 ? Math.PI - a : -a, s > 0 ? Math.PI + a : a); c.stroke();
    for (const z of [-1, 1]) { c.beginPath(); c.arc(s * hx, z * hz, 0.8, 0, 7); c.save(); c.clip(); c.strokeRect(-hx, -hz, hx * 2, hz * 2); c.restore(); }
  }
});

/** The turf is painted once on the GPU, in washes and brush strokes: too many layers to redo per frame. */
function paintTurf(r: THREE.WebGLRenderer) {
  const rt = new THREE.WebGLRenderTarget(mx * 2 * FINE, mz * 2 * FINE, { generateMipmaps: true, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace, anisotropy: 16, depthBuffer: false });
  const lines = markings();
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    toneMapped: false, depthTest: false, blending: THREE.NoBlending, uniforms: { uLines: { value: lines } },
    vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: /* glsl */ `uniform sampler2D uLines; varying vec2 u; ${NOISE}
      void main(){
        vec2 p=vec2(u.x*${mx * 2}.-${mx}.,(1.-u.y)*${mz * 2}.-${mz}.);
        float mow=step(.5,fract((p.x+${hx}.)/8.)), mow2=step(.5,fract((p.y+${hz}.)/9.));
        float wash=fbm(p*.22), str=vn(vec2(p.x*5.+p.y*1.2,p.y*1.4)+vn(p*2.)*2.);
        float t=mow*.42+mow2*.10+(wash-.5)*.75+(str-.5)*.42+.24; t=mix(clamp(t,0.,1.),q3(t),.72);
        vec3 g=mix(vec3(.050,.235,.030),vec3(.20,.48,.045),t); g=mix(g,vec3(.36,.55,.06),smoothstep(.62,.66,wash)*.35);
        float ln=texture2D(uLines,u).r*smoothstep(.12,.42,vn(p*7.)+.28);
        gl_FragColor=vec4(g,ln); // the lines apart: snow, mud and water treat them differently
      }`,
  }));
  q.frustumCulled = false;
  r.setRenderTarget(rt); r.render(q, new THREE.Camera()); r.setRenderTarget(null);
  lines.dispose(); q.geometry.dispose(); (q.material as THREE.Material).dispose();
  return rt.texture;
}

function heavens() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(380, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { a: sky.top, b: sky.mid, c: sky.low, cl: sky.cloudL, cd: sky.cloudD, cover: sky.cover, ...sun, uT: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */ `uniform vec3 a,b,c,cl,cd,uSun,uShade; uniform float uT,cover,uGrey; varying vec3 d; ${NOISE}
      void main(){
        vec3 n=normalize(d); float y=max(n.y,0.), turn=atan(n.z,n.x);
        vec3 o=mix(mix(c,b,smoothstep(0.,.22,y)),a,smoothstep(.15,.75,y));
        // Heaped clouds in three painted tones, drifting.
        for(int i=0;i<3;i++){ float k=float(i),lift=.05+k*.13; vec2 p=vec2(turn*3.4*(1.5-k*.3)+k*7.3+uT*.012*(1.+k),(y-lift)*(9.-k*2.));
          float body=fbm(p*vec2(1.,1.3)+vec2(k*3.,0.))*1.25+.18*vn(p*4.), m=body-(1.12-cover*.62)-abs(p.y-.35)*.36, t=fbm(p*vec2(1.,1.3)+vec2(k*3.,0.)+vec2(uSun.x*.16,-.2))*1.25-body;
          vec3 q=mix(cl,cd,smoothstep(-.02,.0,t)*.55+smoothstep(.10,.12,t)*.45); o=mix(o,mix(q,c,.25+.1*k),smoothstep(0.,.012,m)*step(-.02,y-lift)); }
        float s=max(dot(n,uSun),0.); o+=vec3(1.,.9,.6)*(pow(s,60.)*.35+smoothstep(.9985,.9988,s))*(1.-uGrey);
        // Hills and trees beyond the corners of the ground.
        float hill=.030+.022*vn(vec2(turn*5.,1.))+.006*vn(vec2(turn*60.,2.)); if(n.y<hill) o=mix(vec3(.10,.27,.20),c,.35)*mix(uShade,vec3(1.),.6);
        gl_FragColor=vec4(o,1.);
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = -1;
  return m;
}

function goal(s: number) {
  const g = new THREE.Group(), white = celMaterial(0xffffff, null, 'smooth'), ink = lineMaterial(0x444455, 0.8);
  const bar = (len: number, r = GOAL.post) => {
    const geo = new THREE.CylinderGeometry(r, r, len, 12), m = new THREE.Mesh(geo, white);
    m.castShadow = true; if (r > 0.05) m.add(new THREE.Mesh(geo, ink));
    return m;
  };
  for (const z of [-GOAL.hz, GOAL.hz]) {
    const p = bar(GOAL.h); p.position.set(0, GOAL.h / 2, z); g.add(p);
    const b = bar(GOAL.h, 0.03); b.position.set(GOAL.depth, GOAL.h / 2, z); g.add(b);
    const t = bar(GOAL.depth, 0.03); t.rotation.z = Math.PI / 2; t.position.set(GOAL.depth / 2, GOAL.h, z); g.add(t);
  }
  const c = bar(GOAL.hz * 2 + 0.14); c.rotation.x = Math.PI / 2; c.position.y = GOAL.h; g.add(c);
  const net = canvasTex(64, 64, (x) => { x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = 5; x.strokeRect(0, 0, 64, 64); });
  net.wrapS = net.wrapT = THREE.RepeatWrapping;
  const panel = (w: number, h: number) => {
    const t = net.clone(); t.repeat.set(w / 0.16, h / 0.16); t.needsUpdate = true;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
  };
  const back = panel(GOAL.hz * 2, GOAL.h); back.rotation.y = Math.PI / 2; back.position.set(GOAL.depth, GOAL.h / 2, 0); g.add(back);
  const top = panel(GOAL.depth, GOAL.hz * 2); top.rotation.x = Math.PI / 2; top.position.set(GOAL.depth / 2, GOAL.h, 0); g.add(top);
  for (const z of [-GOAL.hz, GOAL.hz]) { const sd = panel(GOAL.depth, GOAL.h); sd.position.set(GOAL.depth / 2, GOAL.h / 2, z); g.add(sd); }
  g.position.x = s * hx; g.scale.x = s;
  return g;
}

/** How far the head is turned in each drawing, in degrees; the other way round is the mirror image. */
const TURNS = [0, 30, 60, 92, 150], ROWS = TURNS.length + 2;
/** Eight supporters: a row of bodies, then a row of heads for every turn of the neck. */
const supporters = () => canvasTex(1024, 256 * ROWS, (c) => {
  const shirts = ['#1f6fe5', '#1f6fe5', '#ffffff', '#d7202f', '#1f6fe5', '#f2b92a', '#2b3a67', '#d7202f'];
  const hair = ['#3b2418', '#1b1720', '#d9982e', '#5b2f1a', '#1b1720', '#8d3f22', '#cfd4de', '#2b1d18'];
  const skin = ['#ffd3ad', '#e5a878', '#ffd3ad', '#a9683f', '#ffd3ad', '#e5a878', '#ffd3ad', '#8a5230'];
  c.lineJoin = c.lineCap = 'round';
  const poly = (p: number[][]) => { c.beginPath(); p.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); c.stroke(); };
  for (let i = 0; i < 8; i++) {
    const up = i % 3 !== 1;
    c.save(); c.translate(i * 128 + 64, 0);
    for (const s of [-1, 1]) {
      c.strokeStyle = INK; c.lineWidth = 24; c.beginPath(); c.moveTo(s * 26, 160); c.lineTo(s * (up ? 46 : 42), up ? 70 + i * 3 : 214); c.stroke();
      c.strokeStyle = skin[i]; c.lineWidth = 14; c.stroke();
    }
    c.strokeStyle = INK; c.lineWidth = 6;
    c.fillStyle = shirts[i]; c.beginPath(); c.moveTo(-34, 256); c.lineTo(-36, 160); c.quadraticCurveTo(0, 138, 36, 160); c.lineTo(34, 256); c.fill(); c.stroke();
    c.fillStyle = 'rgba(20,20,90,.28)'; c.beginPath(); c.moveTo(6, 256); c.lineTo(12, 152); c.lineTo(36, 160); c.lineTo(34, 256); c.fill();
    TURNS.forEach((deg, r) => {
      const a = (deg * Math.PI) / 180, R = 31, at = (o: number) => Math.sin(a + o) * R, seen = (o: number) => Math.cos(a + o);
      c.save(); c.translate(0, 256 * (r + 1)); c.strokeStyle = INK; c.lineWidth = 6;
      if (deg > 40 && deg < 120) { c.fillStyle = skin[i]; poly([[22, 112], [38 + (deg > 80 ? 4 : 0), 123], [24, 130]]); } // nose
      c.fillStyle = skin[i]; c.beginPath(); c.ellipse(0, 112, R, 34, 0, 0, 7); c.fill(); c.stroke();
      if (deg < 120) {
        c.fillStyle = INK;
        for (const o of [-0.43, 0.43]) if (seen(o) > 0.12) { c.beginPath(); c.ellipse(at(o) * (deg > 80 ? 0.72 : 0.92), 117, 2.2 + 2 * seen(o), 7, 0, 0, 7); c.fill(); }
        c.fillStyle = '#8b2430'; c.beginPath(); c.ellipse(at(0) * 0.86, 133, 2 + 7 * Math.max(0.25, seen(0)), up ? 8 : 3, 0, 0, 7); c.fill();
      }
      c.fillStyle = hair[i];
      const e = deg < 20 ? -99 : deg < 120 ? -Math.cos(a - 0.25) * R - 2 : 99; // where the hair at the side of the head ends
      if (e > 40) poly([[-36, 124], [-41, 84], [-22, 80], [-14, 58], [4, 74], [22, 60], [28, 80], [40, 88], [34, 124], [18, 140], [2, 134], [-18, 141]]);
      else {
        if (e > -40) { poly([[-34, 96], [-37, 124], [Math.min(-22, e - 8), 138], [e, 124], [e + 3, 98]]); if (deg > 40) { c.fillStyle = skin[i]; c.lineWidth = 4; c.beginPath(); c.ellipse(e + 5, 117, 6, 8, 0, 0, 7); c.fill(); c.stroke(); c.lineWidth = 6; c.fillStyle = hair[i]; } }
        const k = at(0) * 0.35;
        poly([[-35, 116 - (deg > 40 ? 10 : 0)], [-40, 84], [-22, 80], [-14, 58], [4, 74], [22, 60], [26, 82], [41, 90], [33, 116 - (deg > 40 ? 12 : 0)], [20 + k * 0.5, 98], [2 + k, 104], [-18 + k, 97]]);
      }
      c.restore();
    });
    if (i % 4 !== 3) { // umbrellas: the rest get wet
      c.translate(0, 256 * (TURNS.length + 1)); c.strokeStyle = INK; c.lineWidth = 6; c.fillStyle = ['#e0453a', '#f2b92a', '#2f7be0', '#fff', '#36b37e', '#8d55c8', '#ffffff', '#fff'][i];
      c.beginPath(); c.moveTo(-61, 68); c.quadraticCurveTo(0, -50, 61, 68); c.quadraticCurveTo(44, 52, 31, 68); c.quadraticCurveTo(15, 52, 0, 68); c.quadraticCurveTo(-15, 52, -31, 68); c.quadraticCurveTo(-44, 52, -61, 68); c.fill(); c.stroke();
      c.fillStyle = 'rgba(20,20,90,.22)'; c.beginPath(); c.moveTo(4, 9); c.quadraticCurveTo(50, 14, 58, 62); c.quadraticCurveTo(44, 52, 31, 66); c.quadraticCurveTo(22, 30, 4, 9); c.fill();
    }
    c.restore();
  }
});

function glow() {
  return canvasTex(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [at, a] of [[0, 1], [0.12, 0.85], [0.4, 0.18], [1, 0]]) g.addColorStop(at, `rgba(255,246,214,${a})`);
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  });
}

export class Stadium {
  group = new THREE.Group();
  private joy = 0;
  private cheerU = { uT: { value: 0 }, uJoy: { value: 0 }, uHop: { value: 0 }, uBall: { value: new THREE.Vector3() }, uLate: { value: new THREE.Vector3() }, uFlock: { value: new THREE.Vector4() } };
  private heaven = heavens();
  private boxes: { m: THREE.Matrix4; c: THREE.Color; edge: boolean }[] = [];
  private seats: { x: number; y: number; z: number; pal: number }[] = [];

  readonly floor: THREE.Mesh;
  private lamps = new THREE.SpriteMaterial({ map: glow(), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0 });

  constructor(r: THREE.WebGLRenderer) {
    this.floor = GROUND(paintTurf(r)); this.floor.renderOrder = 1; // after everything that hides it: each of its pixels is dear
    this.group.add(this.heaven, this.floor, goal(1), goal(-1));
    this.stand(hx * 2 + 22, 2, (u, d) => [u, -hz - 8.5 - d], 0);
    for (const s of [-1, 1]) this.stand(hz * 2 + 6, 1, (u, d) => [s * (hx + 10.5 + d), u - 3], Math.PI / 2);
    for (const x of [-52, 52]) { this.box(1.3, 34, 1.3, 0x6b7ba0, x, 17, -hz - 9); this.box(8, 4.5, 0.6, 0xdde6f5, x, 35, -hz - 9);
      for (let i = 0; i < 7; i++) { const s = new THREE.Sprite(this.lamps); s.scale.setScalar(i ? 4.5 : 30); s.position.set(x + (i ? (i % 3 - 1) * 2.4 : 0), 35 + (i ? (i > 3 ? 1 : -1) : 0), -hz - 8); this.group.add(s); }
    }
    this.boards();
    this.buildBoxes();
    this.buildCrowd();
  }

  private box(a: number, b: number, c: number, color: number, x: number, y: number, z: number, ry = 0, edge = true) {
    this.boxes.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(a, b, c)), c: new THREE.Color(color), edge });
  }

  /** `at(u, d)` places a point u metres along the stand and d metres back from its front. */
  private stand(len: number, tiers: number, at: (u: number, d: number) => [number, number], ry: number) {
    const put = (a: number, b: number, c: number, col: number, u: number, y: number, d: number, edge = true) => { const [x, z] = at(u, d); this.box(a, b, c, col, x, y, z, ry, edge); };
    for (let k = 0; k < tiers; k++) {
      for (let i = 0; i < 9; i++) {
        const d = k * 11 + i * 0.95, y = 1.5 + k * 7.2 + i * 0.62;
        put(len, 1, 0.97, i % 2 ? 0x8fa0be : 0x9fb0cc, 0, y - 0.5, d, false);
        let left = -1; // seat still waiting for a friend
        for (let u = -len / 2 + 0.5; u < len / 2; u += 0.86) {
          if (Math.random() < 0.07 || Math.abs(u % 16) < 0.8) { left = -1; continue; } // empty seats and stairways
          const [x, z] = at(u + (Math.random() - 0.5) * 0.2, d);
          // Neighbours come in pairs that share a number, with opposite signs: they turn to each other.
          const pair = left >= 0; left = pair ? -1 : this.seats.length;
          this.seats.push({ x, y: y + 0.72 + Math.random() * 0.14, z, pal: pair ? -this.seats[this.seats.length - 1].pal : 0.01 + Math.random() * 0.98 });
        }
      }
      put(len, k ? 2.2 : 1.5, 0.4, k ? 0x20418f : 0x35508f, 0, k ? k * 7.2 + 0.1 : 0.75, k * 11 - 0.7);
    }
    const back = tiers * 11, top = tiers * 7.2 + 5.5;
    put(len + 4, 0.7, 19, 0xe9eef8, 0, top, back - 5);
    put(len + 4, 1.5, 0.5, 0x2458c4, 0, top - 0.1, back - 14.6);
    put(len + 4, top, 1, 0x46557c, 0, top / 2, back + 1.5);
    for (let u = -len / 2, i = 0; u <= len / 2; u += 14, i++) {
      put(0.6, top, 0.6, 0x5d6d92, u, top / 2, back - 1, false);
      put(0.12, 3.6, 0.12, 0xf4f6fa, u, top + 2, back - 14.4, false);
      put(2.4, 1.5, 0.08, i % 2 ? 0x1f6fe5 : 0xffffff, u + 1.25, top + 3, back - 14.4);
    }
  }

  private buildBoxes() {
    const unit = new THREE.BoxGeometry(1, 1, 1), mesh = new THREE.InstancedMesh(unit, celMaterial(0xffffff, null, 'flat'), this.boxes.length);
    const e = new THREE.EdgesGeometry(unit).attributes.position, pts: number[] = [], v = new THREE.Vector3();
    this.boxes.forEach((b, i) => {
      mesh.setMatrixAt(i, b.m); mesh.setColorAt(i, b.c);
      if (b.edge) for (let k = 0; k < e.count; k++) { v.fromBufferAttribute(e, k).applyMatrix4(b.m); pts.push(v.x, v.y, v.z); }
    });
    mesh.frustumCulled = false;
    const lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.group.add(mesh, new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x1b2440 })));
  }

  private boards() {
    const ads = [['COPPA DEL CASO', '#0b3fae', '#ffd92e'], ['GOLAZO COLA', '#f7c81e', '#161616'], ['TURBO GOMME', '#dc2430', '#fff'], ['RADIO CURVA', '#f7f8fb', '#0b3fae'], ['BAR DA GINO', '#17845a', '#fff']];
    const geo: THREE.BufferGeometry[][] = ads.map(() => []);
    const board = (x: number, z: number, ry: number, i: number) => geo[i % ads.length].push(new THREE.BoxGeometry(8, 1.15, 0.2).rotateY(ry).translate(x, 0.6, z));
    for (let i = 0; i < 12; i++) board((i - 5.5) * 8, -hz - 5, 0, i);
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) board(s * (hx + 5.6), (i - 3) * 8, -s * Math.PI / 2, i + 1);
    ads.forEach(([t, bg, fg], i) => {
      const map = canvasTex(1024, 160, (c) => {
        c.fillStyle = bg; c.fillRect(0, 0, 1024, 160);
        const g = c.createLinearGradient(0, 0, 0, 160); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(10,10,60,.3)');
        c.fillStyle = g; c.fillRect(0, 0, 1024, 160);
        const mine = i === 0; if (mine) c.drawImage(icon, 16, 4, 152, 152); // our own board carries the trophy
        c.fillStyle = fg; c.font = `92px ${LETTERS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.setTransform(1, 0, -0.16, 1, 14, 0); c.fillText(t, mine ? 584 : 512, 84, mine ? 800 : 940);
      });
      const m = new THREE.Mesh(mergeGeometries(geo[i])!, celMaterial(0xffffff, map, 'flat')); m.castShadow = true; this.group.add(m);
    });
  }

  private buildCrowd() {
    const n = this.seats.length, g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 2);
    g.index = q.index; g.attributes = { ...q.attributes }; g.instanceCount = n;
    const at = new Float32Array(n * 4), pal = new Float32Array(n);
    this.seats.forEach((s, i) => at.set([s.x, s.y, s.z, Math.floor(Math.random() * 8) + Math.random() * 0.99], i * 4));
    this.seats.forEach((s, i) => { pal[i] = s.pal; }); g.setAttribute('pal', new THREE.InstancedBufferAttribute(pal, 1));
    g.setAttribute('seat', new THREE.InstancedBufferAttribute(at, 4));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      toneMapped: false, uniforms: { map: { value: supporters() }, ...sun, ...this.cheerU, uRain: wet.uRain },
      // Everything about a supporter is worked out on the GPU: turning to the camera, bouncing, cheering.
      vertexShader: /* glsl */ `attribute vec4 seat; attribute float pal; uniform float uT,uJoy,uHop; uniform vec3 uBall,uLate; uniform vec4 uFlock; varying vec2 u,hd,um; varying vec3 q; varying float lit; uniform float uRain; ${SHADE}
        void main(){
          float k=floor(seat.w), h=fract(seat.w); u=vec2((uv.x+k)/8.,(uv.y+${ROWS - 1}.)/${ROWS}.);
          float hop=max(0.,sin(uHop+h*6.283))*(.05+uJoy*.5);
          q=seat.xyz+vec3(0.,hop,0.); lit=1.-standShade(q+vec3(0.,.4,0.)); if(abs(q.x)>49.&&q.x*uSun.x>0.) lit=uGrey; // the sun is behind that end
          // Eyes on the ball, some quicker than others. A few chat with the friend in the next seat or follow the birds.
          float who=abs(pal), turn=fract(sin(floor(uT*.28+who*17.)*12.9+who*431.)*43758.5);
          vec2 e=mix(uBall.xz,uLate.xz,h)-q.xz; bool ends=abs(q.x)>49.;
          if(uFlock.w>.5&&fract(who*7.3+h)<.22) e=uFlock.xz-q.xz;
          if(uJoy<.2&&turn<.13) e=(ends?vec2(0.,1.):vec2(1.,0.))*sign(pal);
          vec2 f=normalize(cameraPosition.xz-q.xz); e=normalize(e+vec2(1e-4));
          float yaw=atan(dot(e,vec2(f.y,-f.x)),dot(e,f)), ya=abs(yaw), row=ya<.26?0.:ya<.78?1.:ya<1.3?2.:ya<2.1?3.:4.;
          hd=vec2(((yaw<0.?1.-uv.x:uv.x)+k)/8.,(uv.y+${ROWS - 2}.-row)/${ROWS}.);
          um=uRain>.12+who*.7?vec2((uv.x+k)/8.,uv.y/${ROWS}.):vec2(-1.);
          vec4 c=viewMatrix*vec4(q,1.); c.xy+=position.xy*(.95+.2*h)*sign(viewMatrix[1][1]); // the mirror camera hangs upside down
          gl_Position=projectionMatrix*c;
        }`,
      fragmentShader: /* glsl */ `uniform sampler2D map; uniform vec3 uShade,uWarm,uHaze; uniform float uHazeK; varying vec2 u,hd,um; varying vec3 q; varying float lit;
        void main(){
          vec4 c=texture2D(map,u), hc=texture2D(map,hd); c=mix(c,hc,step(.5,hc.a)); if(um.x>=0.){ vec4 b=texture2D(map,um); c=mix(c,b,step(.5,b.a)); } if(c.a<.5) discard;
          float deep=smoothstep(-36.,-58.,q.z)*.35, l=step(.5,lit)*step(deep,.17); // the upper rows sit under the roof
          vec3 o=mix(c.rgb*uShade*(1.-deep),c.rgb*uWarm,l);
          gl_FragColor=vec4(mix(o,uHaze,uHazeK*smoothstep(45.,190.,length(cameraPosition-q))),1.);
          #include <colorspace_fragment>
        }`,
    }));
    m.frustumCulled = false; this.group.add(m);
  }

  cheer() { this.joy = 1; }
  /** Floodlights come on under the clouds. */
  lights(v: number) { this.lamps.opacity = v; }

  /** `ball` and `flock`: what there is to look at. */
  update(time: number, dt: number, ball: THREE.Vector3, flock?: { x: number; z: number }) {
    this.cheerU.uBall.value.copy(ball); this.cheerU.uLate.value.lerp(ball, 1 - Math.exp(-dt * 2.2));
    if (flock) this.cheerU.uFlock.value.set(flock.x, 0, flock.z, 1); else this.cheerU.uFlock.value.w = 0;
    this.joy = Math.max(0, this.joy - dt / 4);
    // Added up frame by frame: multiplying the time by a pace that changes would make the whole crowd shake.
    this.cheerU.uHop.value = (this.cheerU.uHop.value + dt * (2 + this.joy * 7)) % (Math.PI * 2);
    this.cheerU.uT.value = time; this.cheerU.uJoy.value = this.joy;
    (this.heaven.material as THREE.ShaderMaterial).uniforms.uT.value = time;
  }
}

export function ballMesh(r: number) {
  const tex = canvasTex(512, 256, (c) => {
    c.fillStyle = '#fdfdfd'; c.fillRect(0, 0, 512, 256);
    // Patches at the icosahedron's vertices, so spin is readable from any side.
    const pts: [number, number][] = [[0, 90], [0, -90]];
    for (let i = 0; i < 5; i++) { pts.push([i * 72, 26.6]); pts.push([i * 72 + 36, -26.6]); }
    c.fillStyle = '#16181d';
    for (const [lon, lat] of pts) {
      const y = 128 - (lat / 180) * 256, st = Math.min(6, 1 / Math.max(0.12, Math.cos((lat * Math.PI) / 180)));
      for (const o of [-512, 0, 512]) { c.beginPath(); c.ellipse((lon / 360) * 512 + o, y, 25 * st, 25, 0, 0, 7); c.fill(); }
    }
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), celMaterial(0xffffff, tex, 'ball'));
  m.castShadow = true;
  return m;
}
