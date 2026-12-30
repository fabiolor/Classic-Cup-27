import { LETTERS } from '../art';
import * as THREE from 'three';
import { clamp, hyp, lerp, smooth } from '../sim/math';
import { ROLL } from '../sim/referee';
import type { Player } from '../sim/types';
import { Faces, HAIRS, HAIR_COLORS, Mood, SKINS, celMaterial, headGeo, lineMaterial } from './toon';

/** Seconds a drawing is held: about 13 drawings a second. */
const HOLD = 0.075;

/** How dirty someone is, 0 to 1: from running through mud, from sliding, from ending up flat in it. */
export interface Soil { run: number; slide: number; fall: number }
/** Share of each kind that reaches a part of the body. Shirts never disappear: teams must stay readable. */
const REACH: Record<string, [run: number, slide: number, fall: number]> = {
  boot: [1, 0.8, 0.5], shin: [0.75, 0.7, 0.5], band: [0.6, 0.7, 0.5], knee: [0.6, 0.8, 0.6], thigh: [0.42, 0.8, 0.5], short: [0.3, 0.8, 0.55], hipj: [0.3, 0.8, 0.55], seat: [0.3, 0.9, 0.6], hips: [0.25, 0.7, 0.5],
  torso: [0.12, 0.3, 0.5], belly: [0.12, 0.25, 0.5], num: [0.12, 0.3, 0.5], yoke: [0.05, 0.15, 0.45], shoulder: [0, 0.15, 0.45], sleeve: [0, 0.15, 0.45], elbow: [0, 0.4, 0.55], arm: [0, 0.4, 0.5], hand: [0, 0.5, 0.5], head: [0, 0.1, 0.34], hair: [0, 0.05, 0.3],
};

/**
 * Procedural articulated player. Every joint is a point in the figure's local space
 * (x forward, y up, z right); limbs are meshes stretched between points and legs use two-bone IK,
 * so feet really reach the ball instead of playing a canned clip.
 */
type P = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

export interface Kit { shirt: number; shorts: number; socks: number; trim: number }

const caps = new Map<string, THREE.BufferGeometry>();
function limbGeo(r0: number, r1: number) {
  const k = `${r0}_${r1}`;
  let g = caps.get(k);
  if (!g) {
    // Unit-length tapered limb with rounded ends, stretched along y at runtime.
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, Math.sin(a) * r0), -0.5 - Math.cos(a) * r0 * 0.9)); }
    for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(a) * r1), 0.5 + Math.sin(a) * r1 * 0.9)); }
    g = new THREE.LatheGeometry(pts, 12);
    caps.set(k, g);
  }
  return g;
}

function numberTexture(n: string, fg: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.font = `${n.length > 1 ? 84 : 104}px ${LETTERS}`;
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = fg;
  x.fillText(n, 64, 68, 124);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const balls = new Map<string, THREE.BufferGeometry>();
function ballGeo(r: number, w = 14, h = 10) {
  const k = `${r}_${w}`;
  let g = balls.get(k);
  if (!g) balls.set(k, (g = new THREE.SphereGeometry(r, w, h)));
  return g;
}

/**
 * Draws every body part of every player with one instanced mesh per shape: twenty-two articulated
 * figures cost about as many draw calls as one.
 */
export class Squad {
  group = new THREE.Group();
  private faces: Faces | null = null;
  private heads: { o: THREE.Object3D; mood: () => Mood; eyes: number }[] = [];
  face(o: THREE.Object3D, mood: () => Mood, eyes: number) { this.heads.push({ o, mood, eyes }); }

  private parts = new Map<THREE.BufferGeometry, { o: THREE.Object3D; c: number }[]>();
  private meshes: { mesh: THREE.InstancedMesh; parts: { o: THREE.Object3D }[]; dirt: THREE.InstancedBufferAttribute }[] = [];

  part(g: THREE.BufferGeometry, color: number) {
    const o = new THREE.Object3D();
    let l = this.parts.get(g);
    if (!l) this.parts.set(g, (l = []));
    l.push({ o, c: color });
    return o;
  }
  build() {
    const cloth = celMaterial(0xffffff, null, 'cloth', true), smooth = celMaterial(0xffffff, null, 'smooth', true), hair = celMaterial(0xffffff, null, 'hair', true), line = lineMaterial(), c = new THREE.Color();
    for (const [g, parts] of this.parts) {
      const own = g.clone(), dirt = new THREE.InstancedBufferAttribute(new Float32Array(parts.length * 2), 2); // shapes are shared between squads, mud is not
      parts.forEach((_, i) => dirt.setY(i, (i * 7.31) % 50)); own.setAttribute('dirt', dirt);
      const mesh = new THREE.InstancedMesh(own, g === headGeo ? smooth : HAIRS.includes(g) ? hair : cloth, parts.length);
      mesh.castShadow = true; mesh.frustumCulled = false;
      parts.forEach((p, i) => mesh.setColorAt(i, c.set(p.c)));
      this.meshes.push({ mesh, parts, dirt });
      this.group.add(mesh);
      // The ink line: the same shape, swollen and seen from the inside.
      const back = new THREE.InstancedMesh(own, line, parts.length);
      back.instanceMatrix = mesh.instanceMatrix; back.instanceColor = mesh.instanceColor; back.frustumCulled = false;
      this.group.add(back);
    }
    this.faces = new Faces(this.heads.map((h) => h.o)); this.group.add(this.faces.mesh);
  }
  /** Copy the posed skeletons to the GPU buffers. */
  flush() {
    for (const { mesh, parts, dirt } of this.meshes) {
      for (let i = 0; i < parts.length; i++) { mesh.setMatrixAt(i, parts[i].o.matrixWorld); dirt.setX(i, parts[i].o.userData.dirt ?? 0); }
      mesh.instanceMatrix.needsUpdate = dirt.needsUpdate = true;
    }
    if (this.faces) { this.heads.forEach((h, i) => this.faces!.set(i, h.mood(), h.eyes)); this.faces.flush(); }
  }
  dispose() { for (const { mesh } of this.meshes) { mesh.dispose(); mesh.geometry.dispose(); } }
}

export class Figure {
  root = new THREE.Group();
  private phase = Math.random() * 6;
  private m: Record<string, THREE.Object3D> = {};
  private print!: THREE.ShaderMaterial;
  private lean = 0;
  private foot = 1; // which foot plays the current touch
  private lastTouch = 9;
  private held = Math.random() * HOLD; // age of the current drawing
  private owed = 0; // animation time not yet drawn
  private lastAct = ''; private lastT = 0;
  private mood: Mood = 'calm';
  private clock = 0;
  carry = false; // both hands on the poles of a stretcher

  /** Big head, big boots, slim limbs: reads from the broadcast camera, leaves room for a face. */
  constructor(p: Player, { shirt, shorts, socks, trim }: Kit, squad: Squad, back = String(p.num), private stout = 0) {
    const skin = SKINS[(p.id * 3 + p.team) % 4];
    const add = (name: string, g: THREE.BufferGeometry, color: number, parent: THREE.Object3D = this.root) => {
      const o = squad.part(g, color);
      this.m[name] = o; parent.add(o);
      return o;
    };
    const ball = (n: string, r: number, c: number) => add(n, ballGeo(r), c);
    const slot = p.num + p.team * 4;
    add('torso', limbGeo(0.135, 0.185), shirt).scale.x = 0.76;
    add('hips', limbGeo(0.145, 0.14), shorts);
    add('neck', limbGeo(0.055, 0.05), skin);
    const head = add('head', headGeo, skin);
    add('hair', HAIRS[slot % HAIRS.length], HAIR_COLORS[(slot * 3 + p.team) % HAIR_COLORS.length], head);
    squad.face(head, () => this.mood, slot);
    ball('collar', 0.085, trim).scale.set(1, 0.45, 1.15);
    const print = celMaterial(0xffffff, numberTexture(back, '#' + trim.toString(16).padStart(6, '0')), 'flat', true); this.print = print;
    print.transparent = true; print.polygonOffset = true; print.polygonOffsetFactor = -2;
    this.m.num = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.29), print);
    this.root.add(this.m.num);
    ball('yoke', 0.182, shirt).scale.set(0.78, 0.6, 1.1);
    ball('seat', 0.15, shorts).scale.set(1, 0.85, 1.08);
    if (stout) {
      // A belly that arrives first, and everything else to match. Limbs are stretched along y only, so this girth stays.
      ball('belly', 0.29, shirt).scale.set(1, 0.92, 1.06);
      this.m.torso.scale.set(1.25, 1, 1.45); this.m.hips.scale.set(1.6, 1, 1.6); this.m.seat.scale.multiplyScalar(1.35);
      this.m.yoke.scale.multiplyScalar(1.2); this.m.neck.scale.set(1.5, 1, 1.5);
      ball('chin', 0.1, skin).scale.set(1.05, 0.62, 1.3); // the second one
    }
    for (const s of ['L', 'R']) {
      ball('shoulder' + s, 0.082, shirt); ball('elbow' + s, 0.043, p.gk ? shirt : skin);
      ball('hipj' + s, 0.122, shorts); ball('knee' + s, 0.066, skin);
      add('sleeve' + s, limbGeo(0.08, 0.078), shirt); add('cuff' + s, limbGeo(0.083, 0.083), trim);
      add('arm' + s, limbGeo(0.04, 0.045), p.gk ? shirt : skin);
      ball('hand' + s, p.gk ? 0.088 : 0.056, p.gk ? 0xf5f5f5 : skin);
      add('short' + s, limbGeo(0.142, 0.128), shorts);
      add('thigh' + s, limbGeo(0.064, 0.085), skin);
      add('shin' + s, limbGeo(0.055, 0.074), socks);
      add('band' + s, limbGeo(0.075, 0.077), trim);
      ball('boot' + s, 0.098, p.gk ? 0x30343c : [0xff7a1a, 0xf4f6fa, 0x2ad0c8, 0xffe14a][slot % 4]).scale.set(1.7, 0.78, 0.9);
      if (stout) for (const n of ['short', 'thigh', 'shin', 'band', 'arm', 'sleeve', 'cuff']) this.m[n + s].scale.set(1.3, 1, 1.3);
    }
  }

  /** Mud on the body. */
  soil(s: Soil) {
    for (const n in this.m) {
      const r = REACH[n.replace(/[LR]$/, '')]; if (!r) continue;
      this.m[n].userData.dirt = clamp(1 - (1 - r[0] * s.run) * (1 - r[1] * s.slide) * (1 - r[2] * s.fall), 0, 0.92);
    }
    this.print.uniforms.dirt.value.set(this.m.num.userData.dirt, 3);
  }

  /** World position of the head, for sweat and breath. */
  headAt(v: THREE.Vector3) { return this.m.head.getWorldPosition(v); }

  private express(p: Player, aiming: boolean, near: boolean, time: number) {
    const k = p.act.kind;
    this.mood = k === 'shot' || k === 'volley' || k === 'dive' || k === 'header' ? 'shout'
      : k === 'stumble' || k === 'roll' || k === 'ko' ? 'pain' : k === 'none' && (p.spent > 0 || (p.tired > 0 && !near)) ? 'pant' : k === 'celebrate' ? 'happy'
      : aiming || near || k === 'slide' || k === 'poke' || k === 'dash' ? 'fierce'
      : (time * 0.31 + p.id * 0.37) % 1 < 0.035 ? 'blink' : 'calm';
  }

  private down(k: string) { return k === 'ko' || k === 'roll' || k === 'stumble'; }

  private limb(name: string, a: P, b: P) {
    const o = this.m[name], d = b.clone().sub(a), l = d.length() || 1e-4;
    o.position.copy(a).addScaledVector(d, 0.5);
    o.quaternion.setFromUnitVectors(UP, d.divideScalar(l));
    o.scale.y = l;
  }

  private joint(a: P, b: P, l1: number, l2: number, pole: P): P {
    const d = b.clone().sub(a);
    let L = d.length();
    const max = (l1 + l2) * 0.998;
    if (L > max) { b.copy(a).addScaledVector(d, max / L); L = max; }
    d.normalize();
    const c = (l1 * l1 - l2 * l2 + L * L) / (2 * L);
    const h = Math.sqrt(Math.max(0, l1 * l1 - c * c));
    const n = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return a.clone().addScaledVector(d, c).addScaledVector(n, h);
  }

  /** Bodies on the floor: the whole figure is laid down and, when in agony, spun about its own length. */
  private lie(a: Player['act'], t: number) {
    if (a.kind !== 'roll' && a.kind !== 'ko') return;
    const r = this.root;
    let lay = smooth(t / (a.kind === 'ko' ? 0.4 : 0.18)), spin = 0;
    if (a.kind === 'ko') lay *= 1 - smooth((t - a.dur + 1.7) / 0.3); // comes round, and sits there for a while
    else {
      const u = clamp(t / ROLL.time, 0, 1);
      spin = Math.PI * 5 * (1 - (1 - u) * (1 - u)) + (u >= 1 ? Math.sin((t - ROLL.time) * 7) * 0.45 : 0); // ends on his back, rocking
      if (a.dur > ROLL.time + 1.6) lay *= 1 - smooth((t - a.dur + 0.5) / 0.4);
    }
    r.rotation.z = -lay * Math.PI / 2;
    r.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
    r.position.y += 0.2 * lay;
  }

  /** `t` is the act time interpolated between simulation ticks. */
  pose(p: Player, x: number, y: number, z: number, facing: number, ball: { x: number; y: number; z: number }, t: number, dt: number, holding: boolean, aiming: boolean) {
    // Goal celebration: real hops, with a crouch between one and the next. Out of the held poses,
    // because the height has to follow every frame.
    let air = 0, crouch = 0;
    if (p.act.kind === 'celebrate') {
      const every = 0.95 + (p.id % 4) * 0.07, u = ((t + p.id * 0.23) % every) / every, up = 0.64;
      if (u < up) { const v = u / up; air = 4 * v * (1 - v) * 0.42; } else crouch = Math.sin(((u - up) / (1 - up)) * Math.PI);
    }
    this.root.position.set(x, y + air, z);
    this.root.rotation.set(0, -facing, 0);
    this.lie(p.act, t);
    // The body glides every frame, but the drawing changes only now and then, and always on the
    // frame that matters: the start of a move and the instant the foot meets the ball.
    this.held += dt; this.owed += dt;
    const hit = p.act.contact > 0 && this.lastT < p.act.contact && t >= p.act.contact;
    const touched = p.touchT < this.lastTouch;
    if (this.held < HOLD && p.act.kind === this.lastAct && !hit && !touched) { this.root.updateMatrixWorld(true); return; }
    dt = this.owed; this.owed = 0; this.held = 0; this.lastAct = p.act.kind; this.lastT = t;
    this.clock += dt;
    this.express(p, aiming, Math.hypot(ball.x - x, ball.z - z) < 2.2, this.clock);
    const c = Math.cos(facing), s = Math.sin(facing);
    const local = (wx: number, wz: number) => [wx * c + wz * s, -wx * s + wz * c];
    const [bx, bz] = local(ball.x - x, ball.z - z);
    const b = V(bx, ball.y - y, bz);
    const speed = hyp(p.vx, p.vz);
    const [vx, vz] = local(p.vx / (speed || 1), p.vz / (speed || 1));
    this.phase += ((speed * dt) / (1.25 + speed * 0.19)) * Math.PI * 2;
    const amp = clamp(speed / 5.2, 0, 1), run = clamp((speed - 5) / 3, 0, 1);
    const ph = this.phase, a = p.act, k = a.kind;
    this.lean = lerp(this.lean, amp * (0.09 + 0.1 * run) * vx, Math.min(1, dt * 10));

    const hip = V(0, 0.92 - 0.05 * amp + 0.035 * amp * Math.abs(Math.cos(ph)), 0);
    const chest = V(this.lean, hip.y + 0.5, vz * amp * 0.08);
    const feet = [0, 1].map((i) => {
      const f = ph + i * Math.PI, sn = Math.sin(f), cs = Math.cos(f);
      const st = -cs * amp * (0.4 + 0.14 * run);
      const lift = Math.max(0, sn) * amp * (0.22 + 0.2 * run + (0.12 + 0.16 * run) * cs);
      return V(st * vx, 0.08 + lift, (i ? 1 : -1) * (0.13 - 0.04 * amp) + st * vz);
    });
    const hands = [0, 1].map((i) => {
      const sw = Math.cos(ph + i * Math.PI) * amp * 0.36;
      return V(chest.x + sw + 0.08, chest.y - 0.44 + amp * 0.17 + Math.max(0, sw) * 0.35, (i ? 1 : -1) * (0.33 - amp * 0.04));
    });
    let headTilt = 0;
    // Short of breath: the chest heaves. Spent: bent double, hands on the knees when standing.
    const blown = p.spent > 0 && (k === 'none' || k === 'cut') && !p.loose ? smooth(p.spent / 0.35) : 0;
    const breath = Math.sin(this.clock * (blown ? 11 : 9));
    if (p.tired > 0 && k === 'none') { chest.y += breath * 0.022; chest.x += 0.05; }
    if (blown) {
      const still = 1 - clamp(speed / 2.2, 0, 1);
      hip.x -= 0.16 * blown; hip.y -= (0.1 + 0.05 * still) * blown;
      chest.lerp(V(hip.x + 0.44, hip.y + 0.2 + breath * 0.035, chest.z * 0.5), blown);
      headTilt = (0.15 - breath * 0.08) * blown;
      for (const i of [0, 1]) {
        const sg = i ? 1 : -1, sway = Math.cos(ph + i * Math.PI) * 0.12;
        feet[i].z = lerp(feet[i].z, sg * 0.2, blown * still);
        hands[i].lerp(V(lerp(chest.x + sway, 0.2, still), lerp(chest.y - 0.5, 0.52, still), sg * 0.22), blown);
      }
    }
    if (k === 'dash') {
      // Launch: low and stretched forward, arms swept back.
      const w = t < a.contact ? 1 : 1 - smooth((t - a.contact) / 0.2);
      chest.x += 0.3 * w; chest.y -= 0.1 * w; hip.y -= 0.05 * w;
      for (const i of [0, 1]) hands[i].lerp(V(chest.x - 0.52, chest.y - 0.16, (i ? 1 : -1) * 0.36), 0.75 * w);
    }
    const pole = V(1, 0.1, 0);

    // Close control: the nearer foot goes to the ball on each touch.
    if (p.touchT < this.lastTouch) this.foot = b.z > 0 ? 1 : 0;
    this.lastTouch = p.touchT;
    if (p.touchT < 0.18 && (k === 'none' || k === 'cut' || k === 'dragback') && b.length() < 1.3 && b.y < 0.8) {
      const w = 1 - smooth(Math.abs(p.touchT - 0.03) / 0.15);
      feet[this.foot].lerp(V(b.x - (k === 'dragback' ? -0.05 : 0.15), Math.max(0.09, b.y - 0.02 + (k === 'dragback' ? 0.15 : 0)), b.z), w);
    }

    const armsOut = (w: number) => {
      hands[0].lerp(V(chest.x - 0.12, chest.y - 0.12, -0.62), w); hands[1].lerp(V(chest.x - 0.12, chest.y - 0.12, 0.62), w);
    };

    if ((k === 'shot' || k === 'pass' || k === 'lob' || k === 'volley') && a.dur) {
      const big = k === 'pass' ? 0.55 : 1;
      const back = V(-0.52 * big, 0.12 + 0.42 * big, 0.14);
      const hit = b.length() < 1.5 ? V(b.x - 0.14, Math.max(0.09, b.y), b.z) : V(0.35, 0.12, 0.12);
      const through = V(0.62 * big + 0.1, 0.18 + 0.62 * big, 0.02);
      feet[0].lerp(V(-0.02, 0.08, -0.14), 0.7);
      if (t < a.contact) {
        const u = t / a.contact;
        feet[1] = u < 0.55 ? feet[1].clone().lerp(back, smooth(u / 0.55)) : back.clone().lerp(hit, smooth((u - 0.55) / 0.45));
      } else {
        const u = (t - a.contact) / (a.dur - a.contact);
        feet[1] = u < 0.4 ? V(0.36, 0.14, 0.1).lerp(through, smooth(u / 0.4)) : through.clone().lerp(feet[1], smooth((u - 0.4) / 0.6));
      }
      const w = Math.sin(Math.min(1, t / a.dur) * Math.PI) * big;
      chest.x -= 0.12 * w; chest.z -= 0.06 * w; hip.y -= 0.03 * w;
      armsOut(w * 0.85);
    } else if (aiming) {
      hip.y -= 0.04; chest.x += 0.1; armsOut(0.45);
      feet[0].set(0.05, 0.08, -0.15); feet[1].set(-0.34, 0.12, 0.14);
    } else if (k === 'heelflick') {
      // 1: right foot rolls the ball up the back of the left calf. 2: hop, left heel whips it overhead.
      const u = t / a.contact;
      const behind = V(-0.3, 0.2, -0.1);
      if (u < 1) {
        const w = smooth(u * 3);
        feet[1].lerp(V(b.x + (u < 0.45 ? 0.02 : -0.17), b.y + (u < 0.45 ? 0.15 : -0.02), b.z + 0.02), w);
        feet[0].lerp(V(lerp(-0.02, -0.12, u), 0.08 + 0.06 * smooth((u - 0.7) / 0.3), b.z * 0.4 - 0.04), w);
        hip.y += 0.05 * smooth((u - 0.6) / 0.4); chest.x += 0.16 * w;
        armsOut(0.75 * w);
      } else {
        const v = clamp((t - a.contact) / (a.dur - a.contact), 0, 1);
        const kick = Math.sin(clamp(v * 1.7, 0, 1) * Math.PI);
        feet[0].lerp(behind.set(-0.5, 0.78, -0.08), kick);
        feet[1].lerp(V(0.2, 0.08, 0.12), 1 - v);
        hip.y += 0.14 * kick; chest.x += 0.2 * (1 - v);
        headTilt = -0.55 * Math.sin(v * Math.PI); // eyes follow the ball over the head
        armsOut(0.9 * (1 - v));
      }
    } else if (k === 'stepover') {
      const u = t / a.dur, an = u * Math.PI * 2;
      const f = u < 0.5 ? 1 : 0, sgn = f ? 1 : -1;
      feet[f].set(b.x + Math.cos(an * 2) * -0.22, 0.2 + Math.sin(u * Math.PI * 2 % Math.PI) * 0.12, b.z + sgn * Math.sin(an) * 0.3 * sgn);
      chest.z += Math.sin(an) * 0.2; hip.y -= 0.08; armsOut(0.6);
    } else if (k === 'cut') {
      const w = Math.sin(clamp(t / a.dur, 0, 1) * Math.PI);
      hip.y -= 0.13 * w; chest.x += 0.08 * w; hip.z -= 0.1 * w * vz; chest.z += vz * 0.2 * w; armsOut(w * 0.8);
    } else if (k === 'dragback') {
      const w = Math.sin(clamp(t / a.dur, 0, 1) * Math.PI);
      hip.y -= 0.1 * w; armsOut(w * 0.8);
    } else if (k === 'slide') {
      const w = smooth(t / 0.12) * (1 - smooth((t - 0.72) / 0.23));
      hip.lerp(V(-0.12, 0.24, 0), w); chest.lerp(V(-0.55, 0.52, -0.08), w);
      feet[1].lerp(V(0.76, 0.14, 0.08), w); feet[0].lerp(V(0.22, 0.14, -0.2), w);
      hands[0].lerp(V(-0.72, 0.08, -0.32), w); hands[1].lerp(V(-0.4, 0.72, 0.5), w);
    } else if (k === 'poke') {
      const w = Math.sin(clamp(t / a.dur, 0, 1) * Math.PI);
      hip.y -= 0.16 * w; feet[1].lerp(V(0.72, 0.1, 0.05), w); feet[0].lerp(V(-0.3, 0.08, -0.14), w); chest.x -= 0.02; armsOut(w * 0.7);
    } else if (k === 'stumble') {
      const w = smooth(t / 0.2) * (1 - smooth((t - 0.72) / 0.28));
      hip.lerp(V(0, 0.17, 0), w); chest.lerp(V(0.5, 0.2, 0), w);
      feet[0].lerp(V(-0.75, 0.2, -0.15), w); feet[1].lerp(V(-0.7, 0.42, 0.15), w);
      hands[0].lerp(V(0.85, 0.08, -0.3), w); hands[1].lerp(V(0.9, 0.1, 0.25), w);
    } else if (k === 'roll') {
      // Curled round the shin, which he will not let go of.
      const w = smooth(t / 0.2) * (a.dur > ROLL.time + 1.6 ? 1 - smooth((t - a.dur + 0.5) / 0.4) : 1), j = Math.sin(t * 16) * 0.025;
      feet[1].lerp(V(0.3 + j, 0.5, 0.1), w); feet[0].lerp(V(-0.08 + 0.12 * Math.sin(t * 9), 0.12, -0.12), w);
      hands[0].lerp(V(0.34 + j, 0.66, 0.02), w); hands[1].lerp(V(0.34 + j, 0.62, 0.17), w);
      chest.x += 0.2 * w; headTilt = (-0.35 + j * 6) * w;
    } else if (k === 'ko') {
      const fall = smooth(t / 0.3), sit = smooth((t - a.dur + 1.7) / 0.3) * (1 - smooth((t - a.dur + 0.55) / 0.5)), sway = Math.sin(t * 5) * 0.07;
      if (t < a.dur - 1.4) {
        // Flat on his face, arms and legs anywhere.
        hands[0].lerp(V(0.05, 1.75, -0.5), fall); hands[1].lerp(V(0.02, 1.25, 0.62), fall);
        feet[0].lerp(V(0, 0.08, -0.26), fall); feet[1].lerp(V(-0.12 * (1 + Math.sin(t * 13)) * (t < 1.2 ? 1 : 0), 0.1, 0.24), fall);
      }
      hip.lerp(V(0, 0.17, 0), sit); chest.lerp(V(0.06 + sway * 0.5, 0.66, sway), sit);
      feet[0].lerp(V(0.72, 0.1, -0.24), sit); feet[1].lerp(V(0.72, 0.1, 0.24), sit);
      hands[0].lerp(V(0.2, 0.98, -0.2), sit); hands[1].lerp(V(-0.3, 0.1, 0.34), sit); // one hand to the head
    } else if (k === 'point') {
      const w = smooth(t / 0.15) * (1 - smooth((t - a.dur + 0.2) / 0.2));
      hands[1].lerp(V(0.62, 1.5, 0.2), w); hands[0].lerp(V(0.24, 1.6, -0.03), w); // one arm out, the whistle in the other hand
    } else if (k === 'dive') {
      const side = a.x * Math.sign(c || 1); // facing is +-x for a keeper on his line
      const u = clamp(t / Math.max(a.contact, 0.12), 0, 1);
      const fall = smooth((t - a.contact - 0.08) / 0.25), up = 1 - smooth((t - a.dur + 0.2) / 0.2);
      const hy = lerp(lerp(1.1, a.y, u), Math.min(a.y, 0.2), fall), reach = lerp(0.15, a.z, u);
      const flat = smooth(u) * clamp(reach / 0.9, 0.15, 1) * up;
      hip.lerp(V(0, lerp(0.5, 0.2, fall) + hy * 0.16 * (1 - fall), -side * 0.05), flat);
      chest.lerp(V(0.03, lerp(0.35 + hy * 0.42, 0.22, fall), side * 0.45), flat);
      const target = V(0.15, hy, side * reach);
      hands[0].lerp(target.clone().add(V(0, 0.08, -0.09)), up); hands[1].lerp(target.clone().add(V(0, -0.06, 0.09)), up);
      feet[0].lerp(V(-0.12, lerp(0.35, 0.14, fall), -side * 0.75), flat); feet[1].lerp(V(0.06, lerp(0.22, 0.1, fall), -side * 0.68), flat);
    } else if (k === 'header') {
      const u = clamp(t / a.dur, 0, 1), w = Math.sin(u * Math.PI);
      chest.x += lerp(-0.16, 0.24, smooth(u * 2.4)) * w; headTilt = 0.4 * w;
      feet[0].lerp(V(-0.28, 0.3, -0.1), w * 0.8); feet[1].lerp(V(-0.16, 0.2, 0.1), w * 0.8); armsOut(w);
    } else if (k === 'celebrate') {
      const j = air / 0.42;
      hip.y -= 0.16 * crouch; chest.y -= 0.18 * crouch; chest.x += 0.1 * crouch;
      for (const i of [0, 1]) {
        const sg = i ? 1 : -1;
        hands[i].set(0.12, lerp(1.35, 1.95, j) - 0.15 * crouch, sg * lerp(0.5, 0.34, j));
        feet[i].set(-0.22 * j * (i ? 1 : 0.4), 0.08 + 0.16 * j * (i ? 1 : 0.3), sg * 0.13);
      }
      headTilt = -0.25 * j;
    } else if (k === 'throw') {
      const u = clamp(t / a.dur, 0, 1);
      hands[1].set(lerp(-0.35, 0.7, smooth(u * 1.6)), lerp(1.75, 1.2, u), 0.25); feet[0].lerp(V(0.35, 0.08, -0.12), 0.8);
    } else if (this.carry) {
      hands[0].set(0.02, 0.78, -0.33); hands[1].set(0.02, 0.78, 0.33);
    } else if (holding) {
      hands[0].set(b.x - 0.02, b.y, b.z - 0.15); hands[1].set(b.x - 0.02, b.y, b.z + 0.15);
    } else if (p.gk && speed < 3) {
      hip.y -= 0.12; chest.x += 0.14; hands[0].set(0.34, 0.95, -0.4); hands[1].set(0.34, 0.95, 0.4);
      feet[0].z = -0.24; feet[1].z = 0.24;
    }

    if (this.stout) {
      // Walks leaning back to balance the load, feet apart, arms held out by his own sides, everything wobbling.
      if (!this.down(k)) chest.x -= 0.05 + 0.03 * amp;
      for (const i of [0, 1]) { const sg = i ? 1 : -1; feet[i].z += sg * 0.05; if (!this.down(k) && k !== 'point' && !blown) hands[i].z += sg * 0.13; }
    }

    // ---- skin the skeleton
    const spine = chest.clone().sub(hip).normalize();
    const neck = chest.clone().addScaledVector(spine, 0.12);
    this.limb('torso', hip.clone().addScaledVector(spine, 0.14), chest.clone().addScaledVector(spine, -0.08));
    this.limb('hips', hip.clone().addScaledVector(spine, -0.02), hip.clone().addScaledVector(spine, 0.06));
    this.limb('neck', chest, neck);
    if (this.stout) {
      const front = V(1, 0, 0).addScaledVector(spine, -spine.x).normalize(), jig = Math.sin(ph * 2 + 0.8) * 0.022 * amp + (p.spent > 0 ? breath * 0.02 : 0);
      this.m.belly.position.copy(hip).addScaledVector(spine, 0.2 + jig).addScaledVector(front, 0.07);
      this.m.chin.position.copy(neck).addScaledVector(spine, 0.03).addScaledVector(front, 0.045);
    }
    const tilt = this.m.torso.quaternion;
    this.m.yoke.position.copy(chest).addScaledVector(spine, -0.03); this.m.yoke.quaternion.copy(tilt);
    this.m.seat.position.copy(hip).addScaledVector(spine, -0.03); this.m.seat.quaternion.copy(tilt);
    const head = this.m.head;
    head.position.copy(neck).addScaledVector(spine, 0.185);
    this.m.collar.position.copy(chest).addScaledVector(spine, 0.085); this.m.collar.quaternion.copy(tilt);
    head.rotation.set(0, 0, -headTilt - (chest.x - hip.x) * 0.5);
    if (k !== 'dive' && k !== 'stumble' && k !== 'slide' && k !== 'roll' && k !== 'ko') head.rotation.y = clamp(-Math.atan2(b.z, b.x), -0.9, 0.9);
    const num = this.m.num;
    const back = V(-1, 0, 0).addScaledVector(spine, spine.x).normalize();
    num.position.copy(hip).lerp(chest, 0.66).addScaledVector(back, 0.18);
    const q = new THREE.Matrix4().makeBasis(spine.clone().cross(back).normalize(), spine, back);
    num.quaternion.setFromRotationMatrix(q);
    const lateral = V(0, 0, 1).addScaledVector(spine, -spine.z).normalize();
    for (const i of [0, 1]) {
      const n = i ? 'R' : 'L', sg = i ? 1 : -1;
      const sh = chest.clone().addScaledVector(spine, -0.02).addScaledVector(lateral, sg * 0.21);
      const el = this.joint(sh, hands[i], 0.28, 0.27, V(-1, -0.4, sg * 0.5));
      this.limb('sleeve' + n, el.clone().lerp(sh, 0.4), sh);
      this.limb('arm' + n, hands[i], el);
      this.limb('cuff' + n, el.clone().lerp(sh, 0.3), el.clone().lerp(sh, 0.36));
      this.m['shoulder' + n].position.copy(sh); this.m['elbow' + n].position.copy(el);
      this.m['hand' + n].position.copy(hands[i]);
      const hp = hip.clone().addScaledVector(lateral, sg * 0.1);
      const knee = this.joint(hp, feet[i], 0.44, 0.43, pole);
      this.m['hipj' + n].position.copy(hp); this.m['knee' + n].position.copy(knee);
      this.limb('short' + n, knee.clone().lerp(hp, 0.42), hp);
      this.limb('thigh' + n, knee, hp);
      this.limb('shin' + n, feet[i], knee);
      this.limb('band' + n, knee.clone().lerp(feet[i], 0.17), knee.clone().lerp(feet[i], 0.1));
      const bt = this.m['boot' + n];
      bt.position.copy(feet[i]).add(V(0.05, -0.015, 0));
      bt.rotation.z = -clamp((feet[i].y - 0.08) * 1.6, 0, 1.1) * (feet[i].x < 0 ? 1 : -0.4);
    }
    this.root.updateMatrixWorld(true);
  }
}
