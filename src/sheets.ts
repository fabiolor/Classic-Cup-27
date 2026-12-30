import { STATS, Sheet, TOP, Stat } from './sim/sheet';

/** Names as shown, in the order the web is drawn: clockwise from the top. */
export const NAMES: Record<Stat, string> = { attack: 'Attacco', defence: 'Difesa', pace: 'Velocità', teamwork: 'Teamwork', technique: 'Tecnica' };
const R = 100, at = (i: number, v: number) => { const a = (i / STATS.length) * Math.PI * 2 - Math.PI / 2, r = (v / TOP) * R; return [Math.cos(a) * r, Math.sin(a) * r]; };
const ring = (v: number | ((i: number) => number)) => STATS.map((_, i) => at(i, typeof v === 'number' ? v : v(i)).map((n) => n.toFixed(1)).join(',')).join(' ');
// A zero still leaves a visible corner, or a lopsided web would fold into a line.
const reach = (v: number) => 0.35 + (v / TOP) * (TOP - 0.35);

/** Five-axis web for one team. `values` may be fractional while the dice are rolling. */
export function web(values: number[], colour: string) {
  const labels = STATS.map((k, i) => {
    const [x, y] = at(i, TOP * 1.2), side = Math.abs(x) < 9 ? 'middle' : x > 0 ? 'start' : 'end';
    const dy = i === 0 ? -14 : y > 50 ? 14 : 0;
    return `<text x="${x.toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${side}"><tspan class="v">${Math.round(values[i])}</tspan><tspan class="k" x="${x.toFixed(1)}" dy="17">${NAMES[k]}</tspan></text>`;
  }).join('');
  const lines = STATS.map((_, i) => { const [x, y] = at(i, TOP); return `<line x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join('');
  const dots = STATS.map((_, i) => { const [x, y] = at(i, reach(values[i])); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5"/>`; }).join('');
  const said = STATS.map((k, i) => `${NAMES[k]} ${Math.round(values[i])}`).join(', ');
  return `<svg viewBox="-205 -160 410 300" role="img" aria-label="${said}"><polygon class="bg" points="${ring(TOP)}"/>${[1, 2, 3, 4].map((v) => `<polygon class="ring" points="${ring(v)}"/>`).join('')}<g class="ring">${lines}</g>`
    + `<g style="--team:${colour}" class="shape"><polygon points="${ring((i) => reach(values[i]))}"/>${dots}</g>${labels}</svg>`;
}
export const list = (s: Sheet) => STATS.map((k) => s[k]);
