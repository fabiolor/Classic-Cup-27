import * as THREE from 'three';
import { CIRCLE, AREA, GOAL, PITCH } from '../sim/constants';

const { hx, hz } = PITCH;

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function grass() {
  const mx = hx + 6, mz = hz + 6, k = 38;
  const tex = canvasTex(mx * 2 * k, mz * 2 * k, (c) => {
    c.scale(k, k); c.translate(mx, mz);
    for (let i = 0; i * 4 < mx * 2; i++) { c.fillStyle = i % 2 ? '#2a7d2c' : '#358e33'; c.fillRect(-mx + i * 4, -mz, 4, mz * 2); }
    for (let i = 0; i < 26000; i++) {
      c.fillStyle = Math.random() < 0.5 ? 'rgba(20,70,15,.10)' : 'rgba(190,230,110,.08)';
      c.fillRect((Math.random() * 2 - 1) * mx, (Math.random() * 2 - 1) * mz, 0.05, 0.22);
    }
    c.strokeStyle = 'rgba(255,255,255,.93)'; c.lineWidth = 0.13;
    c.strokeRect(-hx, -hz, hx * 2, hz * 2);
    c.beginPath(); c.moveTo(0, -hz); c.lineTo(0, hz); c.stroke();
    c.beginPath(); c.arc(0, 0, CIRCLE, 0, 7); c.stroke();
    c.fillStyle = '#fff';
    for (const x of [0, hx - AREA.spot, AREA.spot - hx]) { c.beginPath(); c.arc(x, 0, 0.14, 0, 7); c.fill(); }
    for (const s of [-1, 1]) {
      c.strokeRect(s > 0 ? hx - AREA.depth : -hx, -AREA.hz, AREA.depth, AREA.hz * 2);
      c.strokeRect(s > 0 ? hx - 5 : -hx, -8.5, 5, 17);
      const a = Math.acos((AREA.depth - AREA.spot) / 5);
      c.beginPath(); c.arc(s * (hx - AREA.spot), 0, 5, s > 0 ? Math.PI - a : -a, s > 0 ? Math.PI + a : a); c.stroke();
      for (const z of [-1, 1]) { c.beginPath(); c.arc(s * hx, z * hz, 0.8, 0, 7); c.save(); c.clip(); c.strokeRect(-hx, -hz, hx * 2, hz * 2); c.restore(); }
    }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(mx * 2, mz * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  return m;
}

function goal(s: number) {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const bar = (len: number, r = GOAL.post) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), white); m.castShadow = true; return m; };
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
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  };
  const back = panel(GOAL.hz * 2, GOAL.h); back.rotation.y = Math.PI / 2; back.position.set(GOAL.depth, GOAL.h / 2, 0); g.add(back);
  const top = panel(GOAL.depth, GOAL.hz * 2); top.rotation.x = Math.PI / 2; top.position.set(GOAL.depth / 2, GOAL.h, 0); g.add(top);
  for (const z of [-GOAL.hz, GOAL.hz]) { const sd = panel(GOAL.depth, GOAL.h); sd.position.set(GOAL.depth / 2, GOAL.h / 2, z); g.add(sd); }
  g.position.x = s * hx; g.scale.x = s;
  return g;
}

export class Stadium {
  group = new THREE.Group();
  private crowd: THREE.InstancedMesh;
  private seats: { x: number; y: number; z: number; o: number; r: number }[] = [];
  private joy = 0;

  constructor() {
    this.group.add(grass(), goal(1), goal(-1));
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(260, 220), new THREE.MeshStandardMaterial({ color: 0xb5533c, roughness: 1 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.03; apron.receiveShadow = true; this.group.add(apron);

    const boards = [['CLASSIC CUP 27', '#0b3fae', '#ffffff'], ['GOLAZO COLA', '#f2c410', '#141414'], ['TURBO GOMME', '#d9232e', '#ffffff'], ['RADIO CURVA', '#ffffff', '#0b3fae']];
    const boardTex = boards.map(([t, bg, fg]) => canvasTex(1024, 128, (c) => {
      c.fillStyle = bg; c.fillRect(0, 0, 1024, 128); c.fillStyle = fg;
      c.font = 'italic 900 92px "Arial Black", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 512, 68, 980);
    }));
    const board = (x: number, z: number, ry: number, i: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 0.12), new THREE.MeshStandardMaterial({ map: boardTex[i % 4], roughness: 0.5 }));
      m.position.set(x, 0.5, z); m.rotation.y = ry; m.castShadow = true; this.group.add(m);
    };
    const nb = Math.ceil(hx / 4) + 1, ne = Math.ceil(hz / 4);
    for (let i = 0; i < nb; i++) board((i - (nb - 1) / 2) * 8, -hz - 4, 0, i);
    for (const s of [-1, 1]) for (let i = 0; i < ne; i++) board(s * (hx + 4.6), (i - (ne - 1) / 2) * 8, -s * Math.PI / 2, i + 1);

    // Three stands; the near side stays open for the broadcast camera.
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8d99a8, roughness: 1 });
    const stand = (len: number, rows: number, place: (u: number, r: number) => [number, number], rot: number) => {
      for (let r = 0; r < rows; r++) {
        const h = 1.2 + r * 0.62;
        const [cx, cz] = place(0, r);
        const st = new THREE.Mesh(new THREE.BoxGeometry(len, h, 1), concrete);
        st.position.set(cx, h / 2, cz); st.rotation.y = rot; st.receiveShadow = true; this.group.add(st);
        for (let u = -len / 2 + 0.4; u < len / 2; u += 0.72) {
          if (Math.random() < 0.1) continue;
          const [x, z] = place(u + (Math.random() - 0.5) * 0.2, r);
          this.seats.push({ x, y: h, z, o: Math.random() * 6.28, r: rot });
        }
      }
    };
    stand(hx * 2 + 20, 15, (u, r) => [u, -hz - 6.5 - r], 0);
    for (const s of [-1, 1]) stand(hz * 2 + 4, 13, (u, r) => [s * (hx + 7.5 + r), u - 2], Math.PI / 2);

    const body = new THREE.CapsuleGeometry(0.24, 0.5, 2, 6);
    this.crowd = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial(), this.seats.length);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 6, 4), new THREE.MeshLambertMaterial(), this.seats.length);
    this.heads = heads;
    const cols = [0x1f6fe5, 0x1f6fe5, 0xffffff, 0xd7263d, 0xf2c410, 0xf28c28, 0x20304a, 0x2e9e6b].map((c) => new THREE.Color(c));
    const skins = [0xf0c09a, 0xc98d62, 0x8a5636].map((c) => new THREE.Color(c));
    this.seats.forEach((_, i) => { this.crowd.setColorAt(i, cols[(Math.random() * cols.length) | 0]); heads.setColorAt(i, skins[(Math.random() * 3) | 0]); });
    this.group.add(this.crowd, heads);
    this.update(0, 0);
  }
  private heads: THREE.InstancedMesh;

  cheer() { this.joy = 1; }

  private frame = 0;
  update(time: number, dt: number) {
    this.joy = Math.max(0, this.joy - dt / 4);
    if (this.frame++ % 2) return; // crowd motion at half rate is plenty
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i];
      const y = s.y + 0.42 + Math.max(0, Math.sin(time * (2 + this.joy * 8) + s.o)) * (0.05 + this.joy * 0.5);
      m.makeTranslation(s.x, y, s.z); this.crowd.setMatrixAt(i, m);
      m.makeTranslation(s.x, y + 0.6, s.z); this.heads.setMatrixAt(i, m);
    }
    this.crowd.instanceMatrix.needsUpdate = this.heads.instanceMatrix.needsUpdate = true;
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
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 }));
  m.castShadow = true;
  return m;
}
