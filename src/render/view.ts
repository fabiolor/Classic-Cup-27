import { LETTERS } from '../art';
import * as THREE from 'three';
import { BALL, DT, PITCH } from '../sim/constants';
import { cloneBall, flightStep, solveShot } from '../sim/ball';
import { clamp, hyp, lerp, smooth, v3, wrap } from '../sim/math';
import { Match, dirOf } from '../sim/match';
import type { Aim } from '../sim/types';
import { Figure, Kit, Soil, Squad } from './figure';
import { Aviary } from './aviary';
import { Effects } from './fx';
import { Fall, Mirror, Tracks, layGround, paintIce, wet } from './ground';
import { setSun, sun as light } from './light';
import { ink, lineMaterial } from './toon';
import { Stadium, ballMesh } from './stadium';

export const KITS: { name: string; code: string; css: string; kit: Kit; gk: Kit }[] = [
  { name: 'Italia', code: 'ITA', css: '#1f6fe5', kit: { shirt: 0x1f6fe5, shorts: 0xffffff, socks: 0x1f6fe5, trim: 0xffffff }, gk: { shirt: 0xf2c410, shorts: 0x222831, socks: 0xf2c410, trim: 0x222831 } },
  { name: 'Spagna', code: 'SPA', css: '#d7202f', kit: { shirt: 0xd7202f, shorts: 0x17234d, socks: 0x17234d, trim: 0xffd034 }, gk: { shirt: 0x35c9a5, shorts: 0x15181d, socks: 0x35c9a5, trim: 0x15181d } },
];

const ORANGE = 0xff7a14; // the ball, in the snow
const STRIDE = 0.72; // metres between footprints
/** How fast mud sticks: per step taken in it, per second spent sliding or lying in it. */
const MUDDY = { step: 0.007, slide: 1.2, fall: 0.6 };
const BALL_SIZE = 1.18; // drawn a little larger than it plays

interface Snap { p: number[][]; b: number[]; }
const shoot = (m: Match): Snap => ({ p: m.players.map((p) => [p.x, p.y, p.z, p.facing]), b: [m.ball.p.x, m.ball.p.y, m.ball.p.z] });


/** Words over somebody's head. */
function cue(text: string, color: string) {
  text = text.replace(/ /g, '  '); // the face has narrow spaces
  const c = document.createElement('canvas'), x = c.getContext('2d')!, font = `84px ${LETTERS}`;
  x.font = font; c.width = Math.ceil(x.measureText(text).width) + 48; c.height = 120;
  x.font = font; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = 22; x.strokeStyle = '#10142e'; x.fillStyle = color;
  x.setTransform(1, 0, -0.14, 1, 9, 0); x.strokeText(text, 22, 62); x.fillText(text, 22, 62);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  s.renderOrder = 11; s.visible = false; s.userData.wide = c.width / c.height;
  return s;
}
export class View {
  renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(34, 1, 0.3, 400);
  private stadium: Stadium;
  private figs: Figure[] = [];
  private squad: Squad | null = null;
  private target: THREE.Mesh;
  private ball = ballMesh(BALL.r);
  private prev!: Snap;
  private sun: THREE.DirectionalLight;
  private marker: THREE.Mesh;
  private ring: THREE.Mesh;
  private cues = { aim: cue('PRENDI LA MIRA', '#ffe14a'), save: cue('PARA!', '#ffffff') };
  private reticle = new THREE.Group();
  private blurRing: THREE.Mesh;
  private dots: THREE.InstancedMesh;
  private time = 0;
  // camera state
  private focus = { x: 0, z: 0 };
  private wide = 1;
  private zoom = 0;
  private swing = 0; // 0 = broadcast, 1 = behind the shooter
  private linger = 0;
  private anchor = { x: 0, z: 0, d: 1 };
  private shake = 0;
  private aviary: Aviary | null = null;
  private fx = new Effects(); private mirror = new Mirror(); private tracks = new Tracks(); private fall = new Fall();
  private look = new THREE.Vector3(); private steps: { x: number; z: number; s: number; soil: Soil }[] = []; private trail = { x: 0, z: 0 };
  private was: { act: string; next: number }[] = [];
  match!: Match;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    // Every colour on screen is painted by the materials: this light only feeds the shadow map.
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.stadium = new Stadium(this.renderer);
    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 1));
    sun.castShadow = true;
    sun.shadow.mapSize.set(Math.min(4096, this.renderer.capabilities.maxTextureSize), Math.min(4096, this.renderer.capabilities.maxTextureSize));
    Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 32, bottom: -32, near: 1, far: 150 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    this.scene.add(sun, sun.target, this.stadium.group, this.ball, this.fx.group, this.fall.group);

    this.ball.add(new THREE.Mesh(new THREE.SphereGeometry(BALL.r, 20, 14), lineMaterial(0x111111, 1.25)));
    this.ball.scale.setScalar(BALL_SIZE);
    this.marker = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.34, 4), new THREE.MeshBasicMaterial({ color: 0xffe14a }));
    this.marker.rotation.x = Math.PI;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 36), new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.85, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    // Broken ring: four arcs, so it never reads as the controlled player.
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
    const arc = (i: number) => new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 10, 1, (i * Math.PI) / 2, 1.05), white);
    this.target = arc(0);
    this.target.add(arc(1), arc(2), arc(3));
    this.target.rotation.x = -Math.PI / 2;
    const over = { transparent: true, depthTest: false, side: THREE.DoubleSide };
    this.blurRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: 0.95, ...over }));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xff2f4f, opacity: 0.28, ...over }));
    this.blurRing.add(fill);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.09, 20), new THREE.MeshBasicMaterial({ color: 0xff2f4f, ...over }));
    this.reticle.add(this.blurRing, dot);
    this.reticle.renderOrder = 10; this.reticle.rotation.y = Math.PI / 2;
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }), 24);
    this.dots.frustumCulled = false;
    this.scene.add(this.marker, this.ring, this.target, this.reticle, this.dots, this.cues.aim, this.cues.save);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  /** Safety net: starts at full quality and gives up resolution only if the game really stutters. */
  pace(dt: number) {
    if (document.hidden || dt > 0.25) return;
    this.lag = this.lag * 0.97 + dt * 0.03; this.settle += dt;
    if (this.settle < 5 || this.lag < 1 / 38 || this.sharp < 0.6) return;
    this.sharp *= 0.8; this.settle = 0; this.resize();
  }
  private lag = 1 / 60; private settle = 0; private sharp = 1;

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(clamp(devicePixelRatio, 1.5, 2) * this.sharp);
    this.renderer.setSize(w, h, false);
    this.renderer.getDrawingBufferSize(ink.res.value); this.mirror.resize(ink.res.value.x, ink.res.value.y);
    this.cam.aspect = w / h;
  }

  setMatch(m: Match) {
    for (const f of this.figs) this.scene.remove(f.root);
    if (this.squad) { this.scene.remove(this.squad.group); this.squad.dispose(); }
    if (this.aviary) { this.scene.remove(this.aviary.group); this.aviary.dispose(); }
    this.aviary = new Aviary(m); this.scene.add(this.aviary.group);
    if (this.sharp < 1) { this.sharp = 1; this.settle = 0; this.lag = 1 / 60; this.resize(); } // one slow match does not blur the next
    const squad = (this.squad = new Squad());
    this.match = m;
    const w = m.weather, soft = w.plan === 'snow' || w.plan === 'rain-mud';
    layGround(w); paintIce(this.renderer, w.plan === 'rain-ice'); this.tracks.reset(soft);
    (this.ball.material as THREE.ShaderMaterial).uniforms.uColor.value.set(w.plan === 'snow' ? ORANGE : 0xffffff);
    this.fx.ground = (x, z) => { const k = w.surface(x, z).kind; return k === 'grass' && w.wet > 0.3 ? 'wet' : k; };
    this.steps = [...m.players, m.referee.p].map((p) => ({ x: p.x, z: p.z, s: 1, soil: { run: 0, slide: 0, fall: 0 } }));
    this.figs = m.players.map((p) => new Figure(p, p.gk ? KITS[p.team].gk : KITS[p.team].kit, squad));
    squad.build();
    this.scene.add(squad.group);
    for (const f of this.figs) this.scene.add(f.root);
    this.prev = shoot(m); this.fx.clear(); this.was = m.players.map(() => ({ act: '', next: 0 }));
    this.focus = { x: 0, z: 0 }; this.swing = this.linger = 0;
  }

  /** Call right before each simulation step, so frames can be interpolated between ticks. */
  snapshot() { this.prev = shoot(this.match); }
  /** Positions jumped (restart): do not interpolate across the cut. */
  cut() { this.prev = shoot(this.match); const f = this.framing(this.match.ball.p.x, this.match.ball.p.z);
    this.focus = { x: f.x, z: f.z }; this.wide = f.wide; this.swing = this.linger = 0; }
  aimedShot() { this.linger = 0.85; }
  goal() { this.stadium.cheer(); this.shake = 0.5; }
  hitPost() { this.shake = Math.max(this.shake, 0.3); }
  get swinging() { return this.swing > 0.06; }

  render(alpha: number, dt: number, draw = true) {
    const m = this.match, a = this.prev;
    this.time += dt;
    ink.seed.value = Math.floor(this.time * 9);
    const bx = lerp(a.b[0], m.ball.p.x, alpha), by = lerp(a.b[1], m.ball.p.y, alpha), bz = lerp(a.b[2], m.ball.p.z, alpha);
    this.ball.position.set(bx, by + BALL.r * (BALL_SIZE - 1), bz);
    const w = m.ball.w, ws = hyp(w.x, w.y, w.z), sdt = dt * m.timescale;
    if (ws > 0.01) this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(w.x / ws, w.y / ws, w.z / ws), ws * sdt));
    m.players.forEach((p, i) => {
      const q = a.p[i];
      this.figs[i].pose(p, lerp(q[0], p.x, alpha), lerp(q[1], p.y, alpha), lerp(q[2], p.z, alpha), q[3] + wrap(p.facing - q[3]) * alpha,
        { x: bx, y: by, z: bz }, p.act.t - DT * (1 - alpha), sdt, m.piece?.kind === 'keeper' && m.piece.taker === p.id, m.aim?.id === p.id);
    });

    this.squad!.flush();
    this.aviary!.update(m, alpha, sdt, this.fx);
    this.effects(m, sdt, dt);
    const act = m.human[0] ? m.players[m.active[0]] : null;
    this.marker.visible = this.ring.visible = !!act && !m.aim && m.phase === 'play' && this.swing < 0.5;
    if (act) {
      const r = this.figs[act.id].root.position;
      // The arrow doubles as a breath gauge: yellow fresh, orange after one dash, red when spent.
      const c = act.spent > 0 ? (Math.sin(this.time * 14) > 0 ? 0xff2f3f : 0x7a1020) : act.tired > 0 ? 0xff8a1f : 0xffe14a;
      (this.marker.material as THREE.MeshBasicMaterial).color.set(c); (this.ring.material as THREE.MeshBasicMaterial).color.set(c);
      this.marker.position.set(r.x, r.y + 2.25 + Math.sin(this.time * 6) * 0.06, r.z);
      this.ring.position.set(r.x, 0.03, r.z);
    }
    // Who the pass would reach, shown before pressing the button.
    const to = m.human[0] && m.phase === 'play' ? m.passTarget(0) : null;
    this.target.visible = !!to;
    if (to) {
      const r = this.figs[to.id].root.position;
      // Orange: an opponent is likely to get there first.
      const from = m.players[m.active[0]];
      if (from && from !== to) (this.target.material as THREE.MeshBasicMaterial).color.set(m.plan(from, to!).safe < 0.05 ? 0xff8a1f : 0xffffff);
      this.target.position.set(r.x, 0.035, r.z); this.target.rotation.z = this.time * 1.5;
    }
    this.drawAim(m, m.aim);
    const guard = m.guard && m.human[m.players[m.guard.id].team] ? m.guard : null, ready = !!act && !m.aim && !guard && m.phase === 'play' && !act.kick && (m.owner === act.id || (m.piece?.taker === act.id && m.piece.kind !== 'keeper')) && m.canAim(act);
    for (const [c, on, id] of [[this.cues.aim, ready, act?.id ?? 0], [this.cues.save, !!guard, guard?.id ?? 0]] as [THREE.Sprite, boolean, number][]) {
      c.visible = on; if (!on) continue;
      const r = this.figs[id].root.position, s = (c === this.cues.aim ? 0.62 : 0.5) * (1 + 0.07 * Math.sin(this.time * 9));
      c.position.set(r.x, r.y + (c === this.cues.aim ? 3 : 2.75), r.z); c.scale.set(s * c.userData.wide, s, 1);
    }
    this.climate(m, sdt);
    this.camera(m, bx, bz, dt);
    this.sun.target.position.set(this.focus.x, 0, this.focus.z * 0.5);
    setSun(clamp((m.half - 1 + m.time / m.halfSeconds) / 2, 0, 1), m.weather.rain, m.weather.snow);
    this.stadium.lights(light.uGrey.value * 0.9);
    this.sun.position.copy(this.sun.target.position).addScaledVector(light.uKey.value, 75);
    this.stadium.update(this.time, dt, this.ball.position, m.birds.flock.find((b) => !b.gone));
    this.fall.update(this.look);
    this.tracks.flush(this.renderer, sdt);
    if (!draw) return;
    if (wet.uWet.value + wet.uIce.value + wet.uMud.value > 0) this.mirror.render(this.renderer, this.scene, this.cam, this.look, [this.stadium.floor, this.fall.group, this.marker, this.ring, this.target, this.reticle, this.dots, this.cues.aim, this.cues.save]);
    this.renderer.render(this.scene, this.cam);
  }

  /** Weather on the ground: uniforms, footprints, and what boots and ball throw up. */
  private climate(m: Match, dt: number) {
    const w = m.weather;
    wet.uRain.value = w.rain; wet.uWet.value = w.wet; wet.uMud.value = w.mud; wet.uIce.value = w.ice; wet.uSnow.value = w.snow; wet.uT.value += dt;
    if (dt <= 0 || w.plan === 'sun') return;
    const soft = (k: string) => k === 'snow' || k === 'mud';
    [...m.players, m.referee.p].forEach((p, i) => {
      const q = this.steps[i], d = hyp(p.x - q.x, p.z - q.z);
      const k = p.act.kind, floor = k === 'slide' ? 'slide' : k === 'dive' || k === 'stumble' || k === 'roll' || k === 'ko' ? 'fall' : null, fig = this.figs[i] ?? this.aviary!.judge;
      if (floor && p.y < 0.3 && w.surface(p.x, p.z).kind === 'mud') { q.soil[floor] += (1 - q.soil[floor]) * (1 - Math.exp(-MUDDY[floor] * dt)); fig.soil(q.soil); }
      if (d < STRIDE) return;
      q.x = p.x; q.z = p.z; q.s = -q.s;
      if (d > 2 || p.y > 0.05) return; // moved by a restart, not on foot
      const v = hyp(p.vx, p.vz) || 1, dx = p.vx / v, dz = p.vz / v, x = p.x - dz * 0.13 * q.s, z = p.z + dx * 0.13 * q.s, on = w.surface(x, z).kind;
      if (on === 'mud') { q.soil.run += (1 - q.soil.run) * MUDDY.step * clamp(v / 5, 0.4, 1.5); fig.soil(q.soil); }
      if (soft(on)) this.tracks.add(x, z, Math.atan2(dz, dx), 0.42, true);
      if (on === 'water') this.fx.splash(x, z, dx, dz, 5, clamp(v / 6, 0.5, 1.2));
      else if (on === 'mud') { if (v > 4) this.fx.splash(x, z, -dx, -dz, 2, 0.8, true); }
      else if (on === 'snow') { if (v > 5) for (let k = 0; k < 2; k++) this.fx.add('powder', x, 0.08, z, { v: [-dx * 1.4 + Math.random() - 0.5, 1 + Math.random(), -dz * 1.4 + Math.random() - 0.5], size: 0.1 + Math.random() * 0.12, life: 0.35, g: 6 }); }
      if ((w.snow > 0 || w.ice > 0.5) && v < 5 && Math.random() < 0.25) this.fx.add('breath', p.x + dx * 0.45, 1.6, p.z + dz * 0.45, { v: [p.vx * 0.7, 0.3, p.vz * 0.7], size: 0.26, life: 0.6 }); // cold air
    });
    const b = m.ball.p, t = this.trail, d = hyp(b.x - t.x, b.z - t.z);
    if (b.y < 0.2 && d > 0.09 && soft(w.surface(b.x, b.z).kind)) {
      const n = d > 1.5 ? 1 : Math.ceil(d / 0.12);
      for (let i = 1; i <= n; i++) this.tracks.add(lerp(b.x, t.x, (i - 1) / n), lerp(b.z, t.z, (i - 1) / n), 0, 0.3, false);
      t.x = b.x; t.z = b.z;
    } else if (b.y >= 0.2) { t.x = b.x; t.z = b.z; }
  }
  /** The ball goes into a puddle. */
  splash(power: number) { const b = this.match.ball, k = clamp(power / 12, 0.4, 1.5); this.fx.splash(b.p.x, b.p.z, b.v.x * 0.12, b.v.z * 0.12, Math.round(6 + 8 * k), 0.7 + k * 0.6); }

  /** A shot has just left the boot. */
  struck(aimed: boolean) { this.fx.strike(this.match.ball.p, aimed); if (aimed) this.shake = Math.max(this.shake, 0.35); }
  /** The ball has hit a bird. */
  birdHit() { this.aviary!.burst(this.match.ball.p, this.fx); this.shake = Math.max(this.shake, 0.25); }
  /** The referee is down. */
  floored() { const r = this.match.referee.p; this.fx.impact(r.x, 1.1, r.z, 1.9, 0xffe14a); this.fx.kickUp(r.x, r.z, r.act.x, r.act.z, 8, 1.2); this.shake = Math.max(this.shake, 0.25); }
  bang(size: number) { const b = this.match.ball.p; this.fx.impact(b.x, b.y, b.z, size, 0xffffff); }

  private effects(m: Match, dt: number, real: number) {
    const head = new THREE.Vector3();
    m.players.forEach((p, i) => {
      const w = this.was[i], r = this.figs[i].root.position, a = p.act, dash = a.kind === 'dash' && a.t < a.contact;
      if (a.kind === 'dash' && (w.act !== 'dash' || a.t < 0.03 && w.next < -0.05)) { this.fx.kickUp(r.x, r.z, a.x, a.z, 8, 1.3); w.next = 0; }
      if (a.kind === 'slide' && a.t < 0.5 && dt > 0 && Math.random() < dt * 30) this.fx.kickUp(r.x, r.z, a.x, a.z, 1, 0.8);
      w.act = a.kind; w.next -= dt;
      if (w.next > 0 || dt <= 0) return;
      if (dash) {
        w.next = 0.028;
        const back = 0.6 + Math.random() * 0.5, s = (Math.random() - 0.5) * 0.9;
        this.fx.add('line', r.x - a.x * back - a.z * s, 0.25 + Math.random() * 1.5, r.z - a.z * back + a.x * s, { v: [-a.x * 1.5, 0, -a.z * 1.5], size: 0.045, len: 1.1 + Math.random() * 1.1, life: 0.2 });
        if (Math.random() < 0.3) this.fx.kickUp(r.x, r.z, a.x, a.z, 1);
      } else if (a.kind !== 'dash' && (p.tired > 0 || p.spent > 0)) {
        const spent = p.spent > 0; w.next = spent ? 0.2 : 0.42;
        this.figs[i].headAt(head);
        const an = Math.random() * 6.28;
        this.fx.add('drop', head.x + Math.cos(an) * 0.2, head.y + 0.16, head.z + Math.sin(an) * 0.2, { v: [Math.cos(an) * 1.3 + p.vx * 0.6, 1.9, Math.sin(an) * 1.3 + p.vz * 0.6], size: 0.15, len: 0.24, life: 0.45, g: 9, color: 0x9fdcff });
        if (spent && Math.random() < 0.6) { const c = Math.cos(p.facing), s = Math.sin(p.facing); this.fx.add('breath', head.x + c * 0.32, head.y - 0.08, head.z + s * 0.32, { v: [c * 1.6 + p.vx * 0.5, 0.35, s * 1.6 + p.vz * 0.5], size: 0.22, life: 0.5 }); }
      }
    });
    const v = m.ball.v;
    this.fx.update(dt, real, this.cam, this.ball.position, hyp(v.x, v.y, v.z), m.owner < 0 && !!m.shot);
  }

  private drawAim(m: Match, aim: Aim | null) {
    this.reticle.visible = !!aim; this.dots.visible = !!aim && !aim.plot; // what the computer is about to do with the curl stays its own business
    if (!aim) return;
    const p = m.players[aim.id], d = dirOf(p.team);
    this.reticle.position.set(d * PITCH.hx, aim.y, aim.z);
    this.blurRing.scale.setScalar(Math.max(0.12, aim.blur));
    // Same solver as the real strike, so the curl shown is the curl you get.
    const spin = v3(0, -aim.curl * 58, d * 12);
    const b = cloneBall(m.ball);
    b.w = spin; b.v = solveShot(b.p, v3(d * PITCH.hx, aim.y, aim.z), 28, spin);
    const mat = new THREE.Matrix4();
    let i = 0;
    for (let k = 0; i < 24; k++) {
      flightStep(b, DT);
      if ((b.p.x - d * PITCH.hx) * d > 0) break;
      if (k % 4 === 3) { mat.makeTranslation(b.p.x, b.p.y, b.p.z); this.dots.setMatrixAt(i++, mat); }
    }
    this.dots.count = i;
    this.dots.instanceMatrix.needsUpdate = true;
  }

  /** Where to look: ahead of the ball, but always keeping the goalmouth in view from the wings. */
  private framing(bx: number, bz: number) {
    const { hx, hz } = PITCH;
    // 1 when a cross is on: ball wide and near the goal line.
    const cross = smooth((Math.abs(bx) - (hx - 16)) / 12) * smooth((Math.abs(bz) - hz * 0.35) / (hz * 0.45));
    const lead = clamp(this.match.ball.v.x * 0.22, -4, 4);
    return { x: clamp(bx + lead, -hx + 11, hx - 11), z: bz * lerp(0.72, 0.42, cross), wide: 1 + cross * 0.22 };
  }

  /** Broadcast camera, plus a fast swing around the pitch to sit behind the shooter. */
  private camera(m: Match, bx: number, bz: number, dt: number) {
    const ez = (r: number) => 1 - Math.exp(-r * dt);
    let { x: fx, z: fz, wide: open } = this.framing(bx, bz);
    let zoom = 0;
    if (m.phase === 'goal' && m.scorer >= 0) { fx = m.players[m.scorer].x; fz = m.players[m.scorer].z; zoom = 1; }
    this.focus.x = lerp(this.focus.x, fx, ez(4.2)); this.focus.z = lerp(this.focus.z, fz, ez(3.2));
    this.wide = lerp(this.wide, open, ez(2.5));
    this.zoom = lerp(this.zoom, zoom, ez(2.2));

    if (m.aim) {
      const p = m.players[m.aim.id];
      this.anchor = { x: p.x, z: p.z, d: dirOf(p.team) };
      this.linger = Math.max(this.linger, 0.01);
    } else this.linger -= dt;
    const on = !!m.aim || !!m.guard || this.linger > 0;
    this.swing = clamp(this.swing + (on ? dt / 0.3 : -dt / 0.42), 0, 1);
    const k = smooth(this.swing);

    const tvLook = new THREE.Vector3(this.focus.x, 0.6 + this.zoom * 0.5, this.focus.z);
    const wide = clamp(1.55 / this.cam.aspect, 1, 1.7) * lerp(this.wide, 1, this.zoom);
    const tvOff = new THREE.Vector3(0, lerp(17.5, 4, this.zoom), lerp(30.5, 11, this.zoom)).multiplyScalar(wide);
    const { x, z, d } = this.anchor;
    // Look along the line to goal, slightly offset so the shooter does not hide the target.
    const gx = d * PITCH.hx - x, L = hyp(gx, z) || 1, nx = gx / L, nz = -z / L;
    const side = 1.15;
    const aimLook = new THREE.Vector3(x + nx * 7 - nz * side * 0.4, 1.25, z + nz * 7 + nx * side * 0.4);
    const aimPos = new THREE.Vector3(x - nx * 4.6 - nz * side, 2.35, z - nz * 4.6 + nx * side);
    const A = new THREE.Spherical().setFromVector3(tvOff), B = new THREE.Spherical().setFromVector3(aimPos.clone().sub(aimLook));
    const sph = new THREE.Spherical(lerp(A.radius, B.radius, k), lerp(A.phi, B.phi, k), A.theta + wrap(B.theta - A.theta) * k);
    const look = tvLook.lerp(aimLook, k);
    this.cam.position.setFromSpherical(sph).add(look);
    this.shake = Math.max(0, this.shake - dt);
    if (this.shake) this.cam.position.y += Math.sin(this.time * 60) * this.shake * 0.12;
    this.cam.fov = lerp(34, 46, k);
    this.cam.updateProjectionMatrix();
    this.cam.lookAt(look); this.look.copy(look);
  }
}
