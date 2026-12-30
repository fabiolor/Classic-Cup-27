import * as THREE from 'three';
import { DT } from '../sim/constants';
import { AID, FLOCK, Hurt, POST } from '../sim/birds';
import { clamp, hyp, lerp, smooth, turnTo, wrap } from '../sim/math';
import type { Match } from '../sim/match';
import type { RefKind } from '../sim/referee';
import type { Player } from '../sim/types';
import { Figure, Kit, Squad } from './figure';
import type { Effects } from './fx';

const BLUE = 0x3f7fe0, WING = 0x2f66c4, TAIL = 0x2a5ab0, CREAM = 0xfff3dc, BEAK = 0xffa31a;
const MEDIC: Kit = { shirt: 0xff8a1e, shorts: 0x263257, socks: 0xffffff, trim: 0xffffff };
const REFEREE: Record<RefKind, Kit> = {
  normal: { shirt: 0x262a35, shorts: 0x15171d, socks: 0x15171d, trim: 0xffe14a },
  fit: { shirt: 0xa6ff2a, shorts: 0x15171d, socks: 0xa6ff2a, trim: 0x15171d }, // fluorescent, like his running shoes
  fat: { shirt: 0x262a35, shorts: 0x15171d, socks: 0x15171d, trim: 0xffe14a },
};
const AWAY = -60; // parts not on stage are parked under the pitch
const HELD = 1 / 13; // drawings a second, like the players
const BEDS = 4; // bandaged birds that can be on stage at once

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const body = new THREE.SphereGeometry(0.17, 16, 12).scale(1.5, 1, 1), belly = new THREE.SphereGeometry(0.15, 14, 10).scale(1.35, 0.9, 0.96);
const head = new THREE.SphereGeometry(0.14, 16, 12), beak = new THREE.ConeGeometry(0.045, 0.14, 8).rotateZ(-Math.PI / 2);
const eye = new THREE.SphereGeometry(0.042, 10, 8), pupil = new THREE.SphereGeometry(0.024, 8, 6), cross = box(0.085, 0.02, 0.03);
const tail = new THREE.ConeGeometry(0.1, 0.3, 4).rotateZ(Math.PI / 2).scale(1, 0.3, 1);
const wing = new THREE.ConeGeometry(0.16, 0.62, 5).rotateX(Math.PI / 2).scale(1.1, 0.2, 1);
const leg = new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5), wrapGeo = new THREE.TorusGeometry(0.112, 0.028, 8, 18);
const tongue = new THREE.SphereGeometry(0.03, 8, 6).scale(1.6, 0.4, 0.8), cheek = new THREE.SphereGeometry(0.03, 8, 6);
const pole = new THREE.CylinderGeometry(0.035, 0.035, 2.7, 8).rotateZ(Math.PI / 2), sheet = box(1.35, 0.05, 0.6), pillow = box(0.62, 0.12, 0.62);

interface Doll { root: THREE.Group; wings: THREE.Group[]; bandage?: THREE.Object3D }

/** The flock, the birds it loses, and the two medics who pick them up. */
export class Aviary {
  group = new THREE.Group();
  private squad = new Squad();
  private flock: Doll[] = []; private beds: Doll[] = [];
  private stretcher = new THREE.Group();
  private medics: { p: Player; f: Figure; a: number }[];
  private judge: Figure; private dizzy: Doll[] = [];
  private axis = 0; private lift = 0.12;
  private time = 0; private puff = 0; private sweat = 0; private spark = 0;

  constructor(m: Match) {
    for (let i = 0; i < FLOCK.size; i++) this.flock.push(this.doll(i === FLOCK.size - 1 ? 'late' : 'well'));
    for (let i = 0; i < BEDS; i++) this.beds.push(this.doll('hurt'));
    const add = (g: THREE.BufferGeometry, c: number, x: number, y: number, z: number) => { const o = this.squad.part(g, c); o.position.set(x, y, z); this.stretcher.add(o); };
    for (const s of [-1, 1]) add(pole, 0xc98a4a, 0, 0, s * 0.33);
    add(sheet, 0xffffff, 0, -0.02, 0); add(pillow, 0x4fb3a5, -0.3, 0.06, 0);
    this.medics = [0, 1].map((i) => {
      const p: Player = { ...m.players[5 + i * 3], id: 40 + i, num: 1 + i * 4, team: i as 0 | 1, gk: false, tired: 0, spent: 0, touchT: 9, loose: false, act: { kind: 'none', t: 0, dur: 0, contact: 0, x: 0, y: 0, z: 0 } };
      const f = new Figure(p, MEDIC, this.squad, '+');
      this.group.add(f.root);
      return { p, f, a: Math.PI / 2 };
    });
    this.judge = new Figure(m.referee.p, REFEREE[m.referee.kind], this.squad, '', m.referee.kind === 'fat' ? 1 : 0); this.group.add(this.judge.root);
    for (let i = 0; i < 3; i++) { const d = this.doll('well'); d.root.scale.setScalar(0.62); this.dizzy.push(d); }
    this.squad.build();
    this.group.add(this.squad.group);
  }

  private doll(kind: 'well' | 'late' | 'hurt'): Doll {
    const root = new THREE.Group();
    const add = (g: THREE.BufferGeometry, c: number, x = 0, y = 0, z = 0, to: THREE.Object3D = root) => { const o = this.squad.part(g, c); o.position.set(x, y, z); to.add(o); return o; };
    const plump = kind === 'late' ? 1.22 : 1;
    add(body, BLUE).scale.set(1, plump, plump); add(belly, CREAM, 0.03, -0.045, 0).scale.set(1, plump, plump);
    add(head, BLUE, 0.25, 0.11, 0); add(beak, BEAK, 0.42, 0.1, 0); add(tail, TAIL, -0.34, 0.03, 0);
    for (const s of [-1, 1]) {
      if (kind === 'hurt') {
        for (const a of [-1, 1]) { const e = add(cross, 0x111111, 0.362, 0.125, s * 0.068); e.rotation.order = 'YXZ'; e.rotation.set(0, Math.PI / 2 - s * 0.5, a * 0.8); }
        add(leg, BEAK, -0.06, -0.24, s * 0.06);
      } else { add(eye, 0xffffff, 0.335, 0.15, s * 0.075); add(pupil, 0x111111, 0.365, 0.152, s * 0.088); }
      if (kind === 'late') add(cheek, 0xff6f7d, 0.34, 0.085, s * 0.095);
    }
    if (kind === 'late') add(tongue, 0xe8525f, 0.42, 0.055, 0.015);
    const wings = [-1, 1].map((s) => {
      const h = new THREE.Group(); h.position.set(-0.02, 0.07, s * 0.1); root.add(h);
      const w = add(wing, WING, 0, 0, s * 0.3, h); if (s < 0) w.rotation.y = Math.PI;
      if (kind === 'late') w.scale.setScalar(0.85); // small wings, a lot of bird to carry
      return h;
    });
    const bandage = kind === 'hurt' ? add(wrapGeo, 0xffffff, 0.235, 0.205, 0) : undefined;
    if (bandage) bandage.rotation.x = Math.PI / 2 - 0.12;
    root.rotation.order = 'YXZ'; root.scale.setScalar(kind === 'hurt' ? 1.5 : 1.45);
    return { root, wings, bandage };
  }

  private flap(d: Doll, a: number) { d.wings.forEach((h, i) => { h.rotation.x = (i ? -1 : 1) * a; }); }

  update(m: Match, alpha: number, dt: number, fx: Effects) {
    const { birds } = m, back = DT * (1 - alpha);
    this.time += dt; this.puff -= dt; this.spark -= dt;
    const t = Math.floor(this.time / HELD) * HELD;
    this.flock.forEach((d, i) => {
      const b = birds.flock[i];
      if (!b || b.gone) { d.root.position.y = AWAY; return d.root.updateMatrixWorld(true); }
      d.root.position.set(b.x - b.vx * back, b.y - b.vy * back, b.z - b.vz * back);
      const heading = -Math.atan2(birds.dir.z, birds.dir.x);
      if (b.late) {
        // All flapping and no gliding, nose up, panting: then the wings go limp and it drops back.
        const hard = smooth(b.effort * 1.6);
        this.flap(d, lerp(-0.25, Math.sin(t * 40) * 1.05, hard));
        d.root.rotation.set(Math.sin(t * 9) * 0.16 * hard, heading + Math.sin(t * 5) * 0.12, lerp(-0.12, 0.42, hard));
        if (this.puff <= 0 && dt > 0) {
          this.puff = 0.13; const a = Math.random() * 6.28, p = d.root.position;
          fx.add('drop', p.x, p.y + 0.35, p.z, { v: [Math.cos(a) * 1.4 + b.vx * 0.5, 2, Math.sin(a) * 1.4 + b.vz * 0.5], size: 0.2, len: 0.32, life: 0.5, g: 9, color: 0x9fdcff });
          if (hard < 0.4) fx.add('breath', p.x + birds.dir.x * 0.8, p.y, p.z + birds.dir.z * 0.8, { v: [b.vx * 0.8, 0.4, b.vz * 0.8], size: 0.32, life: 0.4 });
        }
      } else {
        const w = t * 9.5 + i * 0.7;
        this.flap(d, Math.sin(w) * 0.75); d.root.position.y += Math.cos(w) * 0.05;
        d.root.rotation.set(Math.sin(t * 1.3 + i) * 0.08, heading, 0.04 + Math.atan2(b.vy, FLOCK.speed) * 0.8);
      }
      d.root.updateMatrixWorld(true);
    });
    this.referee(m, t, back, dt, fx);
    this.rescue(m, back, dt);
    this.patients(m, t, back, fx);
    this.squad.flush();
  }

  private referee(m: Match, t: number, back: number, dt: number, fx: Effects) {
    const p = m.referee.p, a = p.act, h = new THREE.Vector3();
    this.judge.pose(p, p.x - p.vx * back, 0, p.z - p.vz * back, p.facing, m.ball.p, Math.max(0, a.t - back), dt, false, false);
    this.judge.headAt(h);
    if (p.tired > 0 && dt > 0 && !m.referee.down && (this.sweat -= dt) <= 0) {
      this.sweat = p.spent > 0 ? 0.16 : 0.34;
      const an = Math.random() * 6.28, c = Math.cos(p.facing), s = Math.sin(p.facing);
      fx.add('drop', h.x + Math.cos(an) * 0.2, h.y + 0.14, h.z + Math.sin(an) * 0.2, { v: [Math.cos(an) * 1.3 + p.vx * 0.6, 1.9, Math.sin(an) * 1.3 + p.vz * 0.6], size: 0.16, len: 0.26, life: 0.45, g: 9, color: 0x9fdcff });
      if (p.spent > 0 && Math.random() < 0.6) fx.add('breath', h.x + c * 0.34, h.y - 0.08, h.z + s * 0.34, { v: [c * 1.6, 0.35, s * 1.6], size: 0.26, life: 0.5 });
    }
    // Out cold: small birds go round and round his head until he is on his feet again.
    const on = a.kind === 'ko' && a.t > 0.5 && a.t < a.dur - 0.4;
    this.dizzy.forEach((d, i) => {
      const an = this.time * 4.2 + (i * Math.PI * 2) / 3;
      if (on) { d.root.position.set(h.x + Math.cos(an) * 0.62, h.y + 0.5 + Math.sin(an * 2) * 0.05, h.z + Math.sin(an) * 0.62); d.root.rotation.set(0.25, -an - Math.PI / 2, 0); this.flap(d, Math.sin(t * 30 + i) * 0.8); }
      else d.root.position.y = AWAY;
      d.root.updateMatrixWorld(true);
    });
  }

  private rescue(m: Match, back: number, dt: number) {
    const { medics: q } = m.birds, moving = hyp(q.vx, q.vz) > 0.1, busy = q.stage !== 'wait';
    const x = q.x - q.vx * back, z = q.z - q.vz * back, heading = Math.atan2(q.vz, q.vx);
    // The stretcher follows the run, and swings broadside on arrival so that nobody treads on the patient.
    const goal = m.birds.hurt.find((h) => h.state === 'down');
    const near = !moving || hyp(x - POST.x, z - POST.z) < 3 || (q.stage === 'out' && !!goal && hyp(x - goal.x, z - goal.z) < 4);
    let want = near ? 0 : heading;
    if (Math.abs(wrap(want - this.axis)) > Math.PI / 2) want += Math.PI; // either end can lead
    this.axis = turnTo(this.axis, want, dt * 5);
    this.lift += clamp((busy ? 0.78 : 0.14) - this.lift, -dt * 2.5, dt * 2.5);
    const ax = Math.cos(this.axis), az = Math.sin(this.axis);
    this.stretcher.position.set(x, this.lift, z); this.stretcher.rotation.y = -this.axis; this.stretcher.updateMatrixWorld(true);
    this.medics.forEach((k, i) => {
      const s = i ? -1 : 1, px = x + ax * s * 1.12, pz = z + az * s * 1.12;
      k.a = turnTo(k.a, moving ? heading : Math.PI / 2, dt * 9);
      k.p.vx = q.vx; k.p.vz = q.vz; k.p.facing = k.a; k.f.carry = busy && this.lift > 0.5;
      k.f.pose(k.p, px, 0, pz, k.a, { x: goal?.x ?? m.ball.p.x, y: 0.2, z: goal?.z ?? m.ball.p.z }, 0, dt, false, false);
    });
  }

  private patients(m: Match, t: number, back: number, fx: Effects) {
    const { hurt, medics: q } = m.birds, sparkle = this.spark <= 0;
    if (sparkle) this.spark = 0.1;
    // More patients than beds: the ones already treated leave first.
    const show = hurt.slice(-BEDS), next = hurt.find((h) => h.state === 'down');
    this.beds.forEach((d, i) => {
      const h: Hurt | undefined = show[i], r = d.root;
      if (!h) { r.position.y = AWAY; return r.updateMatrixWorld(true); }
      let treated = h.state === 'carried' || h.state === 'safe', dizzy = h.state !== 'fall';
      const onBed = (k: number) => { r.position.x = lerp(h.x, this.stretcher.position.x, k); r.position.z = lerp(h.z, this.stretcher.position.z, k); };
      if (h.state === 'fall') {
        const u = Math.max(0, h.t - back);
        r.position.set(h.x, Math.max(0.3, h.y), h.z); r.rotation.set(u * 9, u * 5, u * 7); this.flap(d, 0.9 * Math.sin(t * 30));
      } else if (h.state === 'down') {
        r.position.set(h.x, 0.27, h.z); r.rotation.set(Math.PI - 0.1, -0.7, 0); this.flap(d, 0.12 + 0.05 * Math.sin(t * 14)); // flat on its back, feet in the air
        if (q.stage === 'load' && h === next) {
          const k = smooth((q.t / AID.load - 0.25) / 0.6);
          onBed(k); r.position.y = lerp(0.27, this.lift + 0.34, k) + Math.sin(k * Math.PI) * 0.7; r.rotation.set((1 - k) * Math.PI, lerp(-0.7, -1.12, k), 0.2 * k);
          treated = k > 0.6;
        }
      } else if (h.state === 'carried') {
        onBed(1); r.position.y = this.lift + 0.34 + 0.03 * Math.abs(Math.sin(t * 12)); r.rotation.set(0, -1.12, 0.2); this.flap(d, -0.55);
      } else {
        // Out of danger: watches the rest of the match from beside the medics.
        const n = hurt.filter((o) => o.state === 'safe').indexOf(h); dizzy = false;
        r.position.set(POST.x + 2.2 + (n % BEDS) * 0.95, 0.42, POST.z); r.rotation.set(0, -1.4, 0.12 + 0.05 * Math.sin(t * 2 + n)); this.flap(d, -0.7);
      }
      d.bandage!.position.y = treated ? 0.205 : AWAY;
      if (dizzy && sparkle) for (let k = 0; k < 3; k++) { const a = t * 5 + k * 2.1; fx.add('spark', r.position.x + 0.2 + Math.cos(a) * 0.5, r.position.y + 0.62 + Math.sin(a) * 0.08, r.position.z + Math.sin(a) * 0.3, { size: 0.34, life: 0.1, color: 0xffe14a }); }
      r.updateMatrixWorld(true);
    });
  }

  /** Feathers everywhere. */
  burst(p: { x: number; y: number; z: number }, fx: Effects) {
    fx.impact(p.x, p.y, p.z, 2.6, 0xffc21f);
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * 6.28, s = 1.5 + Math.random() * 4;
      fx.add('feather', p.x, p.y, p.z, { v: [Math.cos(a) * s, 0.5 + Math.random() * 3, Math.sin(a) * s], size: 0.2, len: 0.42, life: 1.4 + Math.random() * 1.3, g: 1.6, color: i % 3 ? BLUE : CREAM });
    }
  }
  dispose() { this.squad.dispose(); }
}
