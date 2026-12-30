import * as THREE from 'three';
import type { Surface } from '../sim/ball';
import { ink } from './toon';

/**
 * Drawn effects: dust, sweat, impact stars, speed lines and the wake of a hard shot. All of them are
 * flat shapes with an ink edge, stepped at a few drawings a second like the players.
 */
const MAX = 420;
export type Puff = 'dust' | 'drop' | 'star' | 'line' | 'breath' | 'feather' | 'spark' | 'powder';
const KINDS: Puff[] = ['dust', 'drop', 'star', 'line', 'breath', 'feather', 'spark', 'powder'];
interface Bit { kind: number; life: number; age: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; size: number; len: number; seed: number; c: THREE.Color }

export class Effects {
  group = new THREE.Group();
  private bits: Bit[] = [];
  private mesh: THREE.InstancedMesh;
  private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private d: THREE.InstancedBufferAttribute;
  // wake of the ball
  private wake: THREE.Mesh; private pts: { p: THREE.Vector3; w: number }[] = []; private hot = 0;
  private wakePos = new Float32Array(TRAIL * 2 * 3); private wakeUv = new Float32Array(TRAIL * 2 * 2);
  private rays: THREE.Mesh; private flash = 0;

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); // position, size
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); // direction, length
    this.d = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); // kind, age 0..1, seed
    g.setAttribute('pa', this.a); g.setAttribute('pb', this.b); g.setAttribute('pd', this.d);
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      toneMapped: false, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 pa; attribute vec4 pb; attribute vec3 pd; varying vec2 q; varying vec3 inf; varying vec3 col; varying float asp;
        void main() {
          vec4 c = viewMatrix * vec4(pa.xyz, 1.0);
          vec2 along = (mat3(viewMatrix) * pb.xyz).xy; float l = length(along);
          along = l > 1e-3 ? along / l : vec2(1.0, 0.0);
          float len = max(pb.w * l, pa.w);
          c.xy += along * position.x * len + vec2(-along.y, along.x) * position.y * pa.w;
          q = position.xy * 2.0; inf = pd; col = instanceColor; asp = len / pa.w;
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 q; varying vec3 inf; varying vec3 col; varying float asp;
        void main() {
          float k = inf.x, age = inf.y, r = length(q), an = atan(q.y, q.x), d; // d < 0 inside the shape
          float edge = 0.13; bool cloud = k < 0.5 || (k > 3.5 && k < 4.5);
          if (k > 6.5) { d = r - 0.9; edge = 0.0; // a clot of snow, no ink around it
          } else if (k > 5.5) { // the little stars that circle a sore head: five plain points
            float s = abs(fract(an / 6.2832 * 5.0 + 0.75) - 0.5) * 2.0; d = r - mix(0.42, 0.95, s); edge = 0.16;
          } else if (k > 4.5) { // feather: a leaf with a quill
            d = abs(q.y) - 0.62 * (1.0 - q.x * q.x); edge = 0.2; if (abs(q.y) < 0.07) d = max(d, -0.1);
          } else if (cloud) { // dust and breath: a cloud eaten away from inside as it fades
            float lobes = 0.70 + 0.13 * abs(sin(an * 2.5 + inf.z * 6.0)) + 0.07 * abs(sin(an * 4.0 - inf.z * 9.0));
            d = r - lobes;
            d = max(d, (age * 1.15 - 0.25) - length(q - vec2(0.3 * sin(inf.z * 40.0), 0.3 * cos(inf.z * 31.0))));
          } else if (k < 1.5) { // sweat drop, pointed at the tail
            float w = 0.55 * sqrt(max(0.0, 1.0 - q.x * q.x)) * (0.5 + 0.5 * q.x);
            d = abs(q.y) - w; edge = 0.16; if (abs(q.x) > 1.0) d = 1.0;
          } else if (k < 2.5) { // impact star
            float s = abs(fract(an / 6.2832 * 9.0 + inf.z) - 0.5) * 2.0;
            float spike = mix(0.36, 0.92 - 0.25 * fract(sin(floor(an / 6.2832 * 9.0 + inf.z) * 12.9) * 43.7), pow(s, 1.6));
            d = max(r - spike, age * 1.1 - 0.35 - r); edge = 0.07;
          } else { // speed line, tapered at both ends
            d = abs(q.y) - (1.0 - pow(abs(q.x), 1.5)) * (1.0 - age); edge = 0.0;
          }
          if (d > 0.0) discard;
          vec3 o = d > -edge ? vec3(0.02, 0.02, 0.05) : col;
          if (cloud && d < -edge && q.y < -0.18) o = col * vec3(0.80, 0.80, 0.90);
          if (k > 1.5 && k < 2.5 && r < 0.34) o = vec3(1.0);
          gl_FragColor = vec4(o, k > 2.5 && k < 3.5 ? 0.85 : 1.0);
          #include <colorspace_fragment>
        }`,
    }), MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 3;

    const wg = new THREE.BufferGeometry(), idx: number[] = [];
    wg.setAttribute('position', new THREE.BufferAttribute(this.wakePos, 3));
    wg.setAttribute('uv', new THREE.BufferAttribute(this.wakeUv, 2));
    for (let i = 0; i < TRAIL - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    wg.setIndex(idx);
    this.wake = new THREE.Mesh(wg, new THREE.ShaderMaterial({
      toneMapped: false, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uHot: { value: 0 }, uSeed: ink.seed },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uHot; uniform float uSeed; varying vec2 vUv;
        void main() {
          float y = abs(vUv.y - 0.5) * 2.0, x = vUv.x; // x: 0 at the ball, 1 at the tail
          float torn = 0.10 * sin(x * 38.0 + uSeed * 5.0) + 0.08 * sin(x * 71.0 - uSeed * 3.0);
          if (y > 1.0 - x * 0.35 + torn * (0.4 + x)) discard;
          if (fract(vUv.y * 4.0 + 0.2 * sin(uSeed)) < x * 0.75 - 0.15) discard; // breaks into strands
          vec3 rim = mix(vec3(0.16, 0.55, 1.0), vec3(1.0, 0.28, 0.02), uHot), mid = mix(vec3(0.55, 0.88, 1.0), vec3(1.0, 0.80, 0.12), uHot);
          gl_FragColor = vec4(y > 0.62 ? rim : y > 0.3 ? mid : vec3(1.0), 0.92 - x * 0.5);
          #include <colorspace_fragment>
        }`,
    }));
    this.wake.frustumCulled = false; this.wake.visible = false; this.wake.renderOrder = 2;

    // Lines rushing in from the edges of the screen when a big shot leaves the boot.
    this.rays = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      toneMapped: false, transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uSeed: ink.seed, uK: { value: 0 }, uC: { value: new THREE.Vector2() }, uRes: ink.res },
      vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uSeed; uniform float uK; uniform vec2 uC; uniform vec2 uRes; varying vec2 p;
        void main() {
          vec2 q = (p - uC) * vec2(uRes.x / uRes.y, 1.0);
          float a = atan(q.y, q.x) * 26.0, id = floor(a), h = fract(sin(id * 91.7 + uSeed * 17.3) * 4375.5);
          float r = length(q), start = 0.75 + h * 0.8 + (1.0 - uK) * 0.6;
          float w = clamp((r - start) * 0.7, 0.0, 0.42);
          if (h < 0.35 || abs(fract(a) - 0.5) > w) discard;
          gl_FragColor = vec4(1.0, 1.0, 1.0, 0.8 * min(1.0, uK * 2.0));
        }`,
    }));
    this.rays.frustumCulled = false; this.rays.visible = false; this.rays.renderOrder = 20;
    this.group.add(this.mesh, this.wake, this.rays);
  }

  add(kind: Puff, x: number, y: number, z: number, o: { v?: [number, number, number]; size?: number; life?: number; len?: number; g?: number; color?: number } = {}) {
    if (this.bits.length >= MAX) this.bits.shift();
    const v = o.v ?? [0, 0, 0];
    this.bits.push({ kind: KINDS.indexOf(kind), x, y, z, vx: v[0], vy: v[1], vz: v[2], g: o.g ?? 0, size: o.size ?? 0.4, len: o.len ?? 0, life: o.life ?? 0.5, age: 0, seed: Math.random(), c: new THREE.Color(o.color ?? 0xffffff) });
  }
  /** What boots throw up depends on what they stand on. */
  ground: (x: number, z: number) => Surface['kind'] | 'wet' = () => 'grass';
  /** Water or mud flying off in all directions, leaning towards (dx, dz). */
  splash(x: number, z: number, dx: number, dz: number, n: number, force: number, mud = false) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = (0.5 + Math.random() * 1.5) * force;
      this.add('drop', x + Math.cos(a) * 0.12, 0.08, z + Math.sin(a) * 0.12, { v: [Math.cos(a) * s + dx, (1.4 + Math.random() * 2) * force, Math.sin(a) * s + dz], size: 0.08 + Math.random() * 0.08, len: 0.2, life: 0.42 + Math.random() * 0.2 * force, g: 9, color: mud ? 0x5a3418 : 0xdcefff });
    }
  }
  /** Dust thrown back by a pair of boots; spray, mud or powder in bad weather. */
  kickUp(x: number, z: number, dx: number, dz: number, n: number, force = 1) {
    const on = this.ground(x, z);
    if (on === 'water' || on === 'wet' || on === 'mud') { this.splash(x - dx * 0.2, z - dz * 0.2, -dx * 1.6 * force, -dz * 1.6 * force, on === 'wet' ? Math.ceil(n / 2) : n, on === 'wet' ? 0.7 : force, on === 'mud'); return; }
    const powder = on === 'snow' || on === 'ice';
    for (let i = 0; i < n; i++) {
      const s = (Math.random() - 0.5) * 2.4, f = -(0.8 + Math.random() * 2.2) * force;
      this.add(powder ? 'powder' : 'dust', x - dx * 0.2, 0.12, z - dz * 0.2, { v: [dx * f - dz * s, 0.5 + Math.random() * 0.9, dz * f + dx * s], size: (powder ? 0.14 : 0.3) + Math.random() * (powder ? 0.18 : 0.3) * force, life: 0.34 + Math.random() * 0.25, g: powder ? 6 : -0.6, color: powder ? 0xffffff : 0xf3efdc });
    }
  }
  impact(x: number, y: number, z: number, size: number, color = 0xffe14a) { this.add('star', x, y, z, { size, life: 0.2, color }); }
  /** `hot`: the aimed, charged shot. */
  strike(p: { x: number; y: number; z: number }, hot: boolean) {
    this.pts.length = 0; this.hot = hot ? 1 : 0;
    this.impact(p.x, p.y + 0.1, p.z, hot ? 2.3 : 1.4, hot ? 0xff9a1f : 0xffe14a);
    if (hot) this.flash = 0.42;
  }
  clear() { this.bits.length = 0; this.pts.length = 0; this.flash = 0; }

  /** `dt` in match time, so everything slows down with the match; `ball` is where it is drawn. */
  update(dt: number, real: number, cam: THREE.Camera, ball: THREE.Vector3, speed: number, flying: boolean) {
    let n = 0;
    const quat = (v: number) => Math.floor(v * 6) / 6;
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bits) {
      const drag = b.kind === 5 ? Math.exp(-2.2 * dt) : b.kind === 0 || b.kind === 4 ? Math.exp(-5 * dt) : 1;
      b.vx *= drag; b.vz *= drag; b.vy = b.vy * drag - b.g * dt;
      b.x += b.vx * dt; b.y = Math.max(0.05, b.y + b.vy * dt); b.z += b.vz * dt;
      const u = b.age / b.life, grow = b.kind === 0 || b.kind === 4 ? 0.6 + 0.7 * quat(u) : b.kind === 2 ? 0.75 + 0.5 * quat(u) : 1;
      this.a.setXYZW(n, b.x, b.y, b.z, b.size * grow);
      const l = b.kind === 1 || b.kind === 3 ? Math.hypot(b.vx, b.vy, b.vz) || 1 : 0;
      const spin = b.seed * 6.3 + Math.sin(quat(b.age) * 5 + b.seed * 9) * 1.4;
      if (b.kind === 5) this.b.setXYZW(n, Math.cos(spin), Math.sin(spin), 0, b.len);
      else this.b.setXYZW(n, l ? b.vx / l : 0, l ? b.vy / l : 0, l ? b.vz / l : 0, b.len || b.size);
      this.d.setXYZ(n, b.kind, quat(u), b.seed);
      this.mesh.instanceColor!.setXYZ(n, b.c.r, b.c.g, b.c.b);
      n++;
    }
    this.mesh.count = n;
    this.a.needsUpdate = this.b.needsUpdate = this.d.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;

    // Wake: only for balls struck in anger.
    const on = flying && speed > 14;
    if (dt > 0) {
      const last = this.pts[0];
      if (on && last && last.p.distanceTo(ball) > 6) this.pts.length = 0; // the ball was moved, not kicked
      if (on && (!this.pts[0] || this.pts[0].p.distanceTo(ball) > 0.16)) this.pts.unshift({ p: ball.clone(), w: 1 });
      for (const q of this.pts) q.w -= dt * 3.6;
      this.pts = this.pts.filter((q) => q.w > 0).slice(0, TRAIL);
    }
    this.wake.visible = this.pts.length > 2;
    if (this.wake.visible) {
      const N = this.pts.length, side = new THREE.Vector3(), dir = new THREE.Vector3(), eye = new THREE.Vector3();
      for (let i = 0; i < TRAIL; i++) {
        const k = Math.min(i, N - 1), q = this.pts[k].p, prev = this.pts[Math.max(0, k - 1)].p, next = this.pts[Math.min(N - 1, k + 1)].p;
        dir.copy(prev).sub(next); eye.copy(cam.position).sub(q); side.crossVectors(dir, eye).normalize();
        const w = (0.1 + 0.11 * this.hot) * (1 + 0.5 * (k / N)) * Math.min(1, this.pts[k].w * 2);
        const head = i === 0 ? ball : q;
        for (const s of [0, 1]) {
          const o = (i * 2 + s) * 3, h = s ? w : -w;
          this.wakePos[o] = head.x + side.x * h; this.wakePos[o + 1] = head.y + side.y * h; this.wakePos[o + 2] = head.z + side.z * h;
          this.wakeUv[(i * 2 + s) * 2] = k / (N - 1); this.wakeUv[(i * 2 + s) * 2 + 1] = s;
        }
      }
      this.wake.geometry.attributes.position.needsUpdate = this.wake.geometry.attributes.uv.needsUpdate = true;
      (this.wake.material as THREE.ShaderMaterial).uniforms.uHot.value = this.hot;
    }
    this.flash = Math.max(0, this.flash - real);
    this.rays.visible = this.flash > 0;
    if (this.rays.visible) {
      const u = (this.rays.material as THREE.ShaderMaterial).uniforms, s = ball.clone().project(cam);
      u.uK.value = this.flash / 0.42; u.uC.value.set(Math.max(-0.6, Math.min(0.6, s.x)), Math.max(-0.6, Math.min(0.6, s.y)));
    }
  }
}
const TRAIL = 40;
