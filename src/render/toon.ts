import * as THREE from 'three';
import { NOISE, SHADE, sun } from './light';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Hand-drawn look: two flat tones, an ink line around the silhouette, painted faces. The other half
 * of the trick is in Figure: poses are held for a few frames, as if each one had been drawn.
 */
const INSTANCE = /* glsl */ `
  #ifdef USE_INSTANCING
    mat4 im = instanceMatrix;
  #else
    mat4 im = mat4(1.0);
  #endif
  mat3 m3 = mat3(im);
  vec3 sc = vec3(dot(m3[0], m3[0]), dot(m3[1], m3[1]), dot(m3[2], m3[2]));
  vec3 wn = normalize(mat3(modelMatrix) * (m3 * (normal / sc)));
  vec4 vp = viewMatrix * modelMatrix * im * vec4(position, 1.0);
`;
const TINT = /* glsl */ `
  #ifdef USE_INSTANCING_COLOR
    tint = instanceColor;
  #else
    tint = uColor;
  #endif
`;

/** Mud on a surface: how much of it is covered, and a seed so that no two parts are stained alike. */
const DIRT = /* glsl */ `
  varying vec2 vDirt;
  #ifdef USE_INSTANCING
    attribute vec2 dirt;
  #else
    uniform vec2 dirt;
  #endif
`;

/** Shared by all materials: which drawing we are on, and the canvas size for constant-width lines. */
export const ink = { seed: { value: 0 }, res: { value: new THREE.Vector2(1280, 720) } };

/** What a surface is made of: cloth has creases, hair a band of gloss; the ball stays bright even in the shade. */
export type Surface = 'cloth' | 'smooth' | 'hair' | 'flat' | 'ball';

export const celMaterial = (color = 0xffffff, map: THREE.Texture | null = null, kind: Surface = 'cloth', dirty = false) => new THREE.ShaderMaterial({
  toneMapped: false,
  defines: { ...(map ? { MAP: 1 } : {}), [kind.toUpperCase()]: 1, ...(dirty ? { DIRTY: 1 } : {}) },
  uniforms: { uColor: { value: new THREE.Color(color) }, uMap: { value: map }, dirt: { value: new THREE.Vector2() }, ...sun },
  vertexShader: /* glsl */ `
    uniform vec3 uColor; varying vec3 tint; varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 wp; varying vec3 op;
    #ifdef DIRTY
    ${DIRT}
    #endif
    void main() { ${INSTANCE} ${TINT}
      #ifdef DIRTY
        vDirt = dirt;
      #endif
      vUv = uv; vN = wn; op = position * sqrt(sc); wp = (modelMatrix * im * vec4(position, 1.0)).xyz;
      vV = (vec4(-vp.xyz, 0.0) * viewMatrix).xyz; gl_Position = projectionMatrix * vp; }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap; uniform vec3 uRim;
    varying vec3 tint; varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 wp; varying vec3 op;
    #ifdef DIRTY
      varying vec2 vDirt;
    #endif
    ${NOISE} ${SHADE}
    void main() {
      vec3 n = normalize(vN), v = normalize(vV), c = tint; float alpha = 1.0;
      #ifdef MAP
        vec4 tx = texture2D(uMap, vUv); c *= tx.rgb; alpha = tx.a;
      #endif
      #ifdef FLAT
        c = mix(c, vec3(0.86, 0.91, 1.0), uFrost * smoothstep(0.6, 0.75, n.y)); // snow lies on whatever faces up
      #endif
      #ifdef DIRTY
        if (vDirt.x > 0.002) { // splashes with a hard edge that spread and join up, darker where still wet
          vec2 q = vec2(op.x * 12.0 + op.z * 9.0, op.y * 14.0 - op.z * 8.0) + vDirt.y;
          float m = vn(q) * 0.62 + vn(q * 2.7 + 5.0) * 0.38, th = mix(0.86, 0.16, vDirt.x), k = smoothstep(th, th + 0.02, m);
          c = mix(c, mix(vec3(0.27, 0.140, 0.055), vec3(0.13, 0.062, 0.024), step(th + 0.17, m)), k);
        }
      #endif
      vec3 nn = n;
      #ifdef CLOTH
        // Folds: bend the normal along slanted creases, so the shadow edge breaks up like drawn cloth.
        float f1 = vn(vec2(op.x * 7.0 + op.y * 5.0, op.y * 9.0 - op.z * 6.0) + tint.rg * 9.0), f2 = vn(vec2(op.z * 8.0 - op.y * 7.0, op.y * 5.0 + op.x * 6.0) + 4.0);
        nn = normalize(n + vec3(f1 - 0.5, (f2 - 0.5) * 0.8, f2 - 0.5) * 0.95);
      #endif
      float open = 1.0 - standShade(wp), l = dot(nn, uKey), aa = fwidth(l) + 0.004;
      float lit = smoothstep(0.10 - aa, 0.10 + aa, l) * open, hi = smoothstep(0.80 - aa, 0.80 + aa, l) * open;
      float up = 0.5 + 0.5 * n.y;
      // Shadow is painted, not dimmed: cool, a little lighter where sky or grass bounces into it.
      vec3 dark = c * uShade * (0.74 + 0.34 * up);
      dark = mix(dark, dark * vec3(0.72, 0.70, 0.86), smoothstep(0.02, -0.02, l + 0.42));
      dark += c * vec3(0.05, 0.13, 0.04) * smoothstep(0.1, -0.7, n.y);
      dark *= mix(1.28, 1.0, open); // players must stay readable where the stadium covers the sun
      vec3 bright = c * uWarm * (0.93 + 0.12 * up), o = mix(dark, bright, lit);
      o = mix(o, min(bright * 1.16 + 0.05, vec3(1.3)), hi * 0.75);
      #ifdef HAIR
        float band = abs(dot(n, normalize(v + vec3(0.0, 0.9, 0.0))) - 0.80 + 0.045 * sin(op.x * 90.0 + op.z * 110.0));
        o = mix(o, o * 1.7 + 0.13, step(band, 0.035) * (0.35 + 0.65 * lit));
      #endif
      #ifdef BALL
        o = max(o, c * 0.82);
      #endif
      #ifndef FLAT
        float rim = 1.0 - max(dot(n, v), 0.0), back = clamp(dot(n, normalize(uKey * vec3(1.0, 0.3, 1.0) + vec3(0.0, 0.02, 0.0))) + 0.35, 0.0, 1.0);
        o = mix(o, o * 0.55 + uRim * 0.55, smoothstep(0.60, 0.64, rim * (0.55 + 0.6 * back)) * mix(0.35, 1.0, lit));
      #endif
      gl_FragColor = vec4(o, alpha);
      #include <colorspace_fragment>
    }`,
});

export const lineMaterial = (color = 0xffffff, width = 1) => new THREE.ShaderMaterial({
  toneMapped: false, side: THREE.BackSide,
  uniforms: { uColor: { value: new THREE.Color(color) }, uSeed: ink.seed, uRes: ink.res, uWidth: { value: width } },
  vertexShader: /* glsl */ `
    uniform vec3 uColor; uniform float uSeed; uniform vec2 uRes; uniform float uWidth; varying vec3 tint;
    float wob(vec3 p) { return sin(dot(p, vec3(17.0, 23.0, 31.0)) + uSeed * 2.4) * 0.5 + sin(dot(p, vec3(-29.0, 11.0, 19.0)) - uSeed * 3.7) * 0.5; }
    void main() {
      ${INSTANCE} ${TINT}
      vec4 c = projectionMatrix * vp;
      vec2 n = (mat3(viewMatrix) * wn).xy;
      n /= max(length(n), 1e-4);
      // Thicker up close, never vanishing far away; every drawing presses the pen differently.
      float px = uRes.y / 720.0 * clamp(52.0 / c.w, 1.15, 4.0) * uWidth * (1.0 + 0.32 * wob(vp.xyz * 0.6 + position));
      c.xy += n * px * 2.0 / uRes * c.w;
      c.z += 0.00045 * c.w; // tuck lines behind the body, so joints do not get outlined
      gl_Position = c;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 tint;
    void main() { gl_FragColor = vec4(tint * 0.035 + vec3(0.006, 0.004, 0.012), 1.0);
      #include <colorspace_fragment>
    }`,
});

// ---------------------------------------------------------------- heads

const HEAD = 0.215;
/** Round skull narrowing to a small chin. The face is painted on a patch with the same shape. */
function skull(g: THREE.BufferGeometry, r: number) {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r;
    const low = Math.max(0, -y);
    const k = 1 - 0.42 * low ** 1.7;
    z *= k * 0.95; x = x * (1 - 0.3 * low ** 1.7) + 0.1 * low;
    y *= y < 0 ? 1.08 : 0.98;
    p.setXYZ(i, x * r, y * r, z * r);
  }
  g.computeVertexNormals();
  return g;
}
export const headGeo = skull(mergeVertices(new THREE.SphereGeometry(HEAD, 26, 20).deleteAttribute('uv').deleteAttribute('normal')), HEAD);
{
  // Anime heads are not lit like balls: the shadow falls in one clean piece on the far side, it
  // never cuts across the eyes. Flatten the normals towards the front and take the vertical out.
  const n = headGeo.attributes.normal as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.set(n.getX(i), n.getY(i) * 0.25 + 0.42, n.getZ(i));
    if (v.x > 0) v.z *= 1 - 0.55 * v.x;
    v.normalize(); n.setXYZ(i, v.x, v.y, v.z);
  }
}
headGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(headGeo.attributes.position.count * 2), 2));
const FACE = 0.92; // half-width of the painted patch, radians
export const faceGeo = skull(new THREE.SphereGeometry(HEAD * 1.015, 18, 14, Math.PI - FACE, FACE * 2, 0.92, 1.45), HEAD * 1.015);

/** A lock of hair: a cone from the skull at (yaw, pitch), leaning along `to`. */
type Lock = [yaw: number, pitch: number, len: number, width: number, lean?: number, drop?: number];
function hairStyle(locks: Lock[], cap = 0.56, fringe = true) {
  const parts: THREE.BufferGeometry[] = [];
  const shell = new THREE.SphereGeometry(HEAD * 1.09, 20, 12, 0, Math.PI * 2, 0, Math.PI * cap);
  shell.rotateZ(0.42); shell.translate(-0.012, 0.012, 0);
  parts.push(shell);
  const all = [...locks];
  if (fringe) for (const [y, l] of [[-0.75, 0.13], [-0.4, 0.15], [-0.08, 0.12], [0.24, 0.16], [0.6, 0.13]]) all.push([y, 0.72, l, 0.07, 0.25, -1.5]);
  for (const [yaw, pitch, len, width, lean = 0, drop = 0] of all) {
    const c = new THREE.ConeGeometry(width, len, 6, 3);
    c.translate(0, len / 2 - 0.02, 0);
    // Bend the lock towards its tip.
    const p = c.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const t = Math.max(0, p.getY(i) / len); p.setX(i, p.getX(i) + lean * len * t * t); }
    const dir = new THREE.Vector3(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw));
    const grow = dir.clone(); grow.y += drop; grow.normalize();
    c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), grow));
    c.translate(dir.x * HEAD * 0.98, dir.y * HEAD * 0.98, dir.z * HEAD * 0.98);
    parts.push(c);
  }
  const g = mergeVertices(mergeGeometries(parts.map((q) => q.deleteAttribute('uv').deleteAttribute('normal').toNonIndexed()))!, 1e-4);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
const ring = (n: number, pitch: number, len: number, width: number, lean = 0, drop = 0, from = 0.9, to = Math.PI * 2 - 0.9): Lock[] =>
  Array.from({ length: n }, (_, i) => [from + ((to - from) * i) / (n - 1), pitch, len * (0.88 + 0.24 * ((i * 7) % 3) / 2), width, lean, drop] as Lock);

export const HAIRS: THREE.BufferGeometry[] = [
  // Wild spikes in every direction
  hairStyle([...ring(7, 0.35, 0.24, 0.085, 0.2), ...ring(5, 0.9, 0.25, 0.09, -0.2), [0.3, 1.2, 0.24, 0.08, 0.3], [-0.5, 1.2, 0.22, 0.08, 0.3]]),
  // Swept back
  hairStyle([...ring(5, 0.25, 0.3, 0.09, 0.35, 0.25, 2, 4.3), ...ring(5, 0.75, 0.32, 0.09, 0.4, 0.1, 1.7, 4.6), [Math.PI, 1.15, 0.34, 0.1, 0.35]]),
  // Tall crest
  hairStyle([[0, 1.05, 0.26, 0.085, -0.3], [0, 1.4, 0.32, 0.09, -0.25], [Math.PI, 1.3, 0.32, 0.09, 0.2], [Math.PI, 0.85, 0.28, 0.085, 0.2], [Math.PI, 0.4, 0.24, 0.08, 0.2]], 0.5, false),
  // Long, falling on the neck
  hairStyle([...ring(8, -0.05, 0.36, 0.085, 0.12, -1.6, 1.35, 4.93), ...ring(5, 0.6, 0.16, 0.08, 0.2, -0.3)]),
  // Short crop
  hairStyle(ring(8, 0.5, 0.11, 0.075, 0.2, 0, 0.8), 0.54),
  // One big side tuft
  hairStyle([...ring(6, 0.3, 0.17, 0.08, 0.2), [0.9, 1.1, 0.36, 0.1, 0.5], [1.4, 0.8, 0.3, 0.09, 0.5], [0.2, 1.3, 0.28, 0.09, 0.5]]),
];
export const HAIR_COLORS = [0x2b2024, 0x6b3a1c, 0xe9b63a, 0x2c4f9e, 0xc9421f, 0xdfe5ee, 0x3a7d5a, 0x5b3a8c, 0x17151c, 0x8a5a2b];
export const SKINS = [0xffd9b8, 0xf6c39a, 0xc98a5c, 0x8f5a3a];

// ---------------------------------------------------------------- faces

export const MOODS = ['calm', 'fierce', 'shout', 'blink', 'happy', 'pain', 'pant'] as const;
export type Mood = typeof MOODS[number];
const IRIS = ['#6b3d1a', '#1f6fd0', '#2c8f4e', '#b5442a'];
const CELL = 256;

/** Every mood by every eye shape, drawn once with the canvas brush. */
function faceAtlas() {
  const c = document.createElement('canvas');
  c.width = CELL * MOODS.length; c.height = CELL * IRIS.length;
  const x = c.getContext('2d')!;
  x.lineCap = 'round'; x.lineJoin = 'round';
  const INK = '#1c1218';
  IRIS.forEach((iris, row) => MOODS.forEach((mood, col) => {
    x.save(); x.beginPath(); x.rect(col * CELL, row * CELL, CELL, CELL); x.clip();
    x.translate(col * CELL + CELL / 2, row * CELL + CELL / 2 - 10); x.scale(1.24, 1.24);
    for (const s of [-1, 1]) {
      x.save(); x.scale(s, 1); x.translate(49, 4);
      const w = 27, h = [33, 27, 30, 25][row] * (mood === 'fierce' ? 0.8 : mood === 'pant' ? 0.72 : mood === 'shout' ? 1.05 : 1), slant = [0, -7, 3, -10][row];
      x.strokeStyle = INK; x.fillStyle = INK;
      if (mood === 'blink' || mood === 'happy' || mood === 'pain') {
        x.lineWidth = 9; x.beginPath();
        if (mood === 'happy') { x.moveTo(-w, 10); x.quadraticCurveTo(0, -24, w, 8); }
        else if (mood === 'blink') { x.moveTo(-w, 4); x.quadraticCurveTo(0, 18, w, 2); }
        else { x.moveTo(-w + 4, 0); x.lineTo(w, -14); x.moveTo(-w + 4, 0); x.lineTo(w, 14); }
        x.stroke();
      } else {
        const eye = new Path2D();
        eye.moveTo(-w + 3, -h * 0.35); eye.quadraticCurveTo(0, -h * 1.15 , w + 3, -h * 0.45 + slant);
        eye.quadraticCurveTo(w + 1, h * 0.75, w * 0.35, h * 0.9); eye.quadraticCurveTo(-w * 0.9, h, -w + 3, -h * 0.35);
        x.fillStyle = '#fff'; x.fill(eye);
        x.save(); x.clip(eye);
        x.fillStyle = iris; x.beginPath(); x.ellipse(-3, 3, 16, h * 0.82, 0, 0, 7); x.fill();
        x.fillStyle = INK; x.beginPath(); x.ellipse(-3, 0, 9, h * 0.5, 0, 0, 7); x.fill();
        x.fillStyle = 'rgba(0,0,0,.28)'; x.fillRect(-40, -h * 1.2, 80, h * 0.75);
        x.fillStyle = '#fff'; x.beginPath(); x.ellipse(-9, -h * 0.3, 6.5, 8, 0, 0, 7); x.ellipse(5, h * 0.42, 3.5, 4, 0, 0, 7); x.fill();
        x.restore();
        x.lineWidth = 9; x.beginPath(); x.moveTo(-w + 1, -h * 0.35); x.quadraticCurveTo(0, -h * 1.15, w + 6, -h * 0.45 + slant); x.stroke();
        x.lineWidth = 4; x.beginPath(); x.moveTo(-w * 0.35, h * 0.93); x.lineTo(w * 0.5, h * 0.86); x.stroke();
      }
      const angry = mood === 'fierce' || mood === 'shout' ? 1 : mood === 'pain' || mood === 'pant' ? -0.7 : 0.25;
      x.lineWidth = 10; x.beginPath(); x.moveTo(-w - 2, -h - 12 + angry * 13); x.lineTo(w + 4, -h - 16 - angry * 7); x.stroke();
      x.restore();
    }
    x.strokeStyle = INK; x.lineWidth = 4; x.beginPath(); x.moveTo(2, 42); x.lineTo(-4, 50); x.stroke();
    x.lineWidth = 6; x.beginPath();
    if (mood === 'shout' || mood === 'happy') {
      const o = mood === 'shout' ? 34 : 24;
      x.moveTo(-25, 68); x.quadraticCurveTo(0, 62, 25, 68); x.quadraticCurveTo(17, 68 + o, 0, 68 + o); x.quadraticCurveTo(-17, 68 + o, -25, 68);
      x.fillStyle = '#7b1f26'; x.fill(); x.stroke();
      x.fillStyle = '#fff'; x.fillRect(-19, 67, 38, 7);
    } else if (mood === 'fierce') { x.moveTo(-15, 76); x.lineTo(16, 72); x.stroke(); }
    else if (mood === 'pant') {
      x.beginPath(); x.ellipse(0, 78, 15, 17, 0, 0, 7); x.fillStyle = '#7b1f26'; x.fill(); x.stroke();
      x.fillStyle = '#e8737a'; x.beginPath(); x.ellipse(0, 88, 9, 6, 0, 0, 7); x.fill();
      // Sweat on the cheek and flushed skin.
      x.fillStyle = 'rgba(225,70,70,.32)'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(s * 58, 52, 17, 9, 0, 0, 7); x.fill(); }
      x.fillStyle = '#bfe9ff'; x.lineWidth = 3.5;
      for (const [dx, dy, r] of [[-78, 26, 9], [74, 58, 8]]) { x.beginPath(); x.moveTo(dx, dy - r * 2); x.quadraticCurveTo(dx + r * 1.5, dy + r, dx, dy + r); x.quadraticCurveTo(dx - r * 1.5, dy + r, dx, dy - r * 2); x.fill(); x.stroke(); }
    }
    else if (mood === 'pain') { x.moveTo(-18, 78); x.lineTo(-7, 71); x.lineTo(5, 79); x.lineTo(17, 71); x.stroke(); }
    else { x.moveTo(-12, 72); x.quadraticCurveTo(0, 78, 14, 71); x.stroke(); }
    x.restore();
  }));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
let atlas: THREE.Texture | null = null;

/** All the faces in one draw call; `cell` picks mood and eye shape for each head. */
export class Faces {
  mesh: THREE.InstancedMesh;
  private cell: THREE.InstancedBufferAttribute;
  constructor(private heads: THREE.Object3D[]) {
    const g = faceGeo.clone();
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(heads.length * 2), 2);
    g.setAttribute('cell', this.cell);
    const mat = new THREE.ShaderMaterial({
      toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
      uniforms: { uMap: { value: (atlas ??= faceAtlas()) } },
      vertexShader: /* glsl */ `attribute vec2 cell; varying vec2 vUv;
        void main() { vUv = (vec2(uv.x + cell.x, uv.y + ${IRIS.length - 1}.0 - cell.y)) / vec2(${MOODS.length}.0, ${IRIS.length}.0); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform sampler2D uMap; varying vec2 vUv;
        void main() { vec4 t = texture2D(uMap, vUv); if (t.a < 0.02) discard; gl_FragColor = t;
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, heads.length);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }
  set(i: number, mood: Mood, eyes: number) { this.cell.setXY(i, MOODS.indexOf(mood), eyes % IRIS.length); this.cell.needsUpdate = true; }
  flush() { this.heads.forEach((h, i) => this.mesh.setMatrixAt(i, h.matrixWorld)); this.mesh.instanceMatrix.needsUpdate = true; }
}
