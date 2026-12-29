import { hyp } from './sim/math';
import { Input, noInput } from './sim/types';

const MOVE: Record<string, [number, number]> = {
  KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};
const USED = new Set([...Object.keys(MOVE), 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Space', 'ShiftLeft', 'ShiftRight']);

/** Keyboard and gamepad merged into one simulation input. */
export class Controls {
  private keys = new Set<string>();
  private pressed = new Set<string>(); // taps shorter than a frame still count once
  private muted = new Set<string>();
  private padMute: [number, number] | null = null;
  private padStick: [number, number] = [0, 0];
  usingPad = false;
  onKey: (code: string) => void = () => {};
  private padWas: boolean[] = [];

  constructor() {
    addEventListener('keydown', (e) => {
      if (USED.has(e.code) && !(e.target instanceof HTMLButtonElement && e.code === 'Space')) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code); this.pressed.add(e.code); this.usingPad = false;
      this.onKey(e.code);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.muted.delete(e.code); });
    addEventListener('blur', () => { this.keys.clear(); this.muted.clear(); });
  }

  /**
   * The camera has just turned, so "right" means something else: directions already held are
   * ignored until released, otherwise the run would drag the reticle (and vice versa).
   */
  muteHeld() {
    // L is both sprint and right curl: a sprint held into the aim must not bend the shot.
    for (const k of this.keys) if (MOVE[k] || k === 'KeyL') this.muted.add(k);
    this.padMute = hyp(...this.padStick) > 0.25 ? [...this.padStick] : null;
  }

  read(aiming: boolean): Input {
    const i = noInput(), on = (c: string) => this.keys.has(c) || this.pressed.has(c);
    for (const k in MOVE) if (on(k) && !this.muted.has(k)) { i.mx += MOVE[k][0]; i.mz += MOVE[k][1]; }
    i.sprint = (on('KeyL') && !aiming) || on('ShiftLeft') || on('ShiftRight');
    i.skill = on('KeyH') || on('Space'); i.pass = on('KeyJ'); i.shoot = on('KeyK');
    i.lob = aiming && on('KeyL') && !this.muted.has('KeyL');
    this.pressed.clear();

    let pads: (Gamepad | null)[] = [];
    try { pads = navigator.getGamepads?.() ?? []; } catch { /* blocked by the embedding page */ }
    const pad = pads.find((p) => p?.connected);
    if (pad) {
      const b = (n: number) => !!pad.buttons[n]?.pressed;
      let x = pad.axes[0] ?? 0, z = pad.axes[1] ?? 0;
      if (hyp(x, z) < 0.22) x = z = 0;
      if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) z = -1; if (b(13)) z = 1;
      this.padStick = [x, z];
      if (this.padMute) {
        if (hyp(x - this.padMute[0], z - this.padMute[1]) > 0.5) this.padMute = null; else x = z = 0;
      }
      if (x || z || pad.buttons.some((q) => q.pressed)) this.usingPad = true;
      if (x || z) { i.mx = x; i.mz = z; }
      i.sprint ||= b(7) || (!aiming && b(5));
      i.shoot ||= b(1); i.skill ||= b(3);
      // While aiming the shoulders bend the shot.
      i.pass ||= aiming ? b(4) : b(0);
      i.lob ||= aiming ? b(5) : b(2);
      const now = pad.buttons.map((q) => q.pressed);
      if (now[9] && !this.padWas[9]) this.onKey('Escape');
      if (now[0] && !this.padWas[0]) this.onKey('PadA');
      this.padWas = now;
    }
    return i;
  }
}
