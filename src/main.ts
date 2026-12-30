import { AIM, DT, PITCH } from './sim/constants';
import { Match } from './sim/match';
import { LEVELS } from './sim/types';
import { REROLLS, STATS, Sheet, TOP, draw, duel } from './sim/sheet';
import { list, web } from './sheets';
import { View, KITS } from './render/view';
import { Controls } from './controls';
import { Sound } from './audio';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = new View($<HTMLCanvasElement>('c'));
const controls = new Controls(), sound = new Sound();
let level = 1, state: 'menu' | 'draw' | 'play' | 'pause' = 'menu', acc = 0, last = performance.now();
let match = demo();

function demo() {
  const m = new Match({ human: [false, false], seed: Date.now() & 0xffff, sheets: [draw(Math.random), draw(Math.random)] });
  view.setMatch(m);
  return m;
}

// ---------------------------------------------------------------- the draw

const COLOURS = ['#2f86ff', '#ff4455'];
let sheets: [Sheet, Sheet] = [draw(Math.random), draw(Math.random)], left = REROLLS, solo = true;
let rolling: { t: number; sides: number[] } | null = null;

/** The one number worth knowing before kick-off: attack here against defence over there. */
const odds = (i: 0 | 1) => (rolling ? '&nbsp;' : `Contrastato, tiene palla il ${Math.round(duel(sheets[i].attack, sheets[1 - i].defence) * 100)}% delle volte`);
const side = (i: number, v: number[]) => { $(`w${i}`).innerHTML = `<h2>${KITS[i].name}${solo && i === 0 ? ' (tu)' : ''}</h2>${web(v, COLOURS[i])}<p>${odds(i as 0 | 1)}</p>`; };
/** Opponents are on the table from the start: whether to throw again is a choice, not a blind bet. */
function table(human: boolean) {
  sound.start();
  solo = human; left = human ? REROLLS : 0; state = 'draw';
  $('menu').hidden = true; $('draw').hidden = false;
  throwDice([0, 1]);
}
function throwDice(sides: number[]) {
  for (const i of sides) { sheets[i] = draw(Math.random); $(`w${i}`).classList.remove('land'); }
  rolling = { t: 0, sides };
  labels();
}
function reroll() { if (state === 'draw' && !rolling && left > 0) { left--; throwDice([0]); } }
function labels() {
  const pad = controls.usingPad, key = (k: string, b: string) => `<kbd>${pad ? b : k}</kbd>`;
  ($('roll') as HTMLButtonElement).disabled = !!rolling || left < 1; $('roll').hidden = !solo;
  $('roll').innerHTML = left ? `${key('H', 'Y')} Ritira i dadi (${left})` : 'Dadi finiti';
  $('kick').innerHTML = `${key('J', 'A')} In campo`;
}
function spin(dt: number) {
  if (!rolling) return;
  const was = Math.floor(rolling.t * 14); rolling.t += dt;
  const step = Math.floor(rolling.t * 14), done = rolling.t > 0.75;
  if (step !== was || done) {
    const sides = rolling.sides; if (done) rolling = null;
    for (const i of [0, 1]) side(i, done || !sides.includes(i) ? list(sheets[i]) : STATS.map(() => Math.random() * TOP));
    if (done) for (const i of sides) $(`w${i}`).classList.add('land');
    sound.play({ kind: done ? 'tackle' : 'touch', power: done ? 6 : 5 });
  }
  if (done) { labels(); $('kick').focus(); }
}
$('roll').onclick = reroll;
$('kick').onclick = () => { if (state === 'draw' && !rolling) start(solo); };

function start(human: boolean) {
  sound.start(); controls.swallow(); $('draw').hidden = true;
  match = new Match({ human: [human, false], level: LEVELS[level], seed: Date.now() & 0xffffff, sheets });
  view.setMatch(match);
  state = 'play'; acc = 0;
  $('menu').hidden = true; $('score').hidden = $('radar').hidden = false; $('hint').hidden = !human;
  ($('go') as HTMLButtonElement).blur();
}

function menu(title: string, sub: string, resume = false) {
  $('ttl').textContent = title; $('sub').textContent = sub;
  $('go').textContent = resume ? 'Riprendi' : 'Gioca';
  $('watch').textContent = resume ? 'Abbandona la partita' : 'Guarda CPU contro CPU';
  $('menu').hidden = false; $('hint').hidden = true; $('timer').hidden = true;
  $('go').focus();
}
const HOME = ['Coppa del Caso', 'Le squadre le decidono i dadi. Attacchi sempre verso destra.'] as const;

function toggle() {
  if (state === 'play') { state = 'pause'; menu('Pausa', `${KITS[0].name} ${match.score[0]} - ${match.score[1]} ${KITS[1].name}`, true); }
  else if (state === 'pause') { state = 'play'; $('menu').hidden = true; $('hint').hidden = !match.human[0]; }
}
$('go').onclick = () => (state === 'pause' ? toggle() : table(true));
$('watch').onclick = () => {
  if (state !== 'pause') return table(false);
  state = 'menu'; match = demo(); $('score').hidden = $('radar').hidden = true; menu(...HOME);
};
controls.onKey = (k) => {
  if (state === 'draw') {
    if (k === 'KeyH' || k === 'PadY') reroll();
    if (k === 'KeyJ' || k === 'PadA') $('kick').click();
    if (k === 'Escape') { state = 'menu'; rolling = null; $('draw').hidden = true; menu(...HOME); }
    return;
  }
  if (k === 'Escape' || k === 'KeyP') toggle();
  if (k === 'KeyM') sound.toggle();
  if (k === 'PadA' && state !== 'play') $('go').click();
};
LEVELS.forEach((l, i) => {
  const b = document.createElement('button');
  b.className = 'lv'; b.textContent = l.name;
  b.onclick = () => { level = i; paint(); };
  $('lv').append(b);
});
const paint = () => [...$('lv').children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === level)));
paint();

let msgT = 0;
function say(text: string, long = false, small = false) {
  const m = $('msg');
  m.className = ''; void m.offsetWidth;
  m.textContent = text; m.className = (long ? 'on long' : 'on') + (small ? ' small' : '');
  clearTimeout(msgT);
  msgT = window.setTimeout(() => (m.className = ''), long ? 3400 : 1500);
}

let freeze = 0; // impact frame: the picture stands still for a blink when a big shot is struck
const PIECES: Record<string, string> = { corner: 'Corner!', freekick: 'Punizione', penalty: 'Rigore!', goalkick: '', kickin: '', kickoff: '' };
function events() {
  for (const e of match.events) {
    if (state === 'play') sound.play(e);
    if (e.kind === 'placed') view.cut();
    if (e.kind === 'shot') view.struck(e.power === 1);
    if (e.kind === 'shot' && e.power === 1) { view.aimedShot(); freeze = 0.07; }
    if (e.kind === 'save') view.bang(1.2);
    if (e.kind === 'bird') { view.birdHit(); freeze = 0.06; }
    if (e.kind === 'ref' && e.text !== 'bump') { view.floored(); freeze = 0.06; }
    if (e.kind === 'goal') view.goal();
    if (e.kind === 'post') { view.hitPost(); view.bang(1.4); }
    if (state !== 'play') continue;
    if (e.kind === 'goal') say('GOL!', true);
    if (e.kind === 'post') say('Palo!');
    if (e.kind === 'ref' && e.text === 'ko') say('Arbitro KO!', false, true);
    if (e.kind === 'ref' && e.text === 'roll') say('Arbitro falciato!', false, true);
    if (e.kind === 'bird') say('Povero uccellino!', false, true);
    if (e.kind === 'half') say('Fine primo tempo', true);
    if (e.kind === 'end') say('Fischio finale', true);
    if (e.kind === 'placed' && PIECES[e.text!]) say(PIECES[e.text!]);
  }
  match.events.length = 0;
}

const radarCtx = $<HTMLCanvasElement>('radar').getContext('2d')!;
function radar() {
  const c = radarCtx, W = c.canvas.width, H = c.canvas.height, k = W / (PITCH.hx * 2 + 4);
  $('radar').hidden = !!match.aim;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H);
  c.fillStyle = 'rgba(10,45,20,.55)'; c.fillRect(0, 0, W, H);
  c.setTransform(k, 0, 0, k, W / 2, H / 2);
  c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 0.4;
  c.strokeRect(-PITCH.hx, -PITCH.hz, PITCH.hx * 2, PITCH.hz * 2);
  c.beginPath(); c.moveTo(0, -PITCH.hz); c.lineTo(0, PITCH.hz); c.stroke();
  for (const p of match.players) {
    const on = match.human[0] && match.active[0] === p.id;
    c.fillStyle = on ? '#ffd92e' : p.team ? '#ff5563' : '#6db1ff';
    c.beginPath(); c.arc(p.x, p.z, on ? 2 : 1.5, 0, 7); c.fill();
  }
  c.fillStyle = '#14161c'; c.beginPath(); c.arc(match.referee.p.x, match.referee.p.z, 1.2, 0, 7); c.fill();
  // The flock shows up here before it reaches the picture.
  c.strokeStyle = '#c9f0ff'; c.lineWidth = 0.7;
  for (const b of match.birds.flock) if (!b.gone) { c.beginPath(); c.moveTo(b.x - 1.4, b.z - 0.9); c.lineTo(b.x, b.z); c.lineTo(b.x + 1.4, b.z - 0.9); c.stroke(); }
  c.fillStyle = '#fff'; c.beginPath(); c.arc(match.ball.p.x, match.ball.p.z, 1.2, 0, 7); c.fill();
}

let shown = '';
function hud() {
  const left = Math.max(0, Math.ceil(match.halfSeconds - match.time));
  $('sc').textContent = `${match.score[0]} - ${match.score[1]}`;
  $('ck').textContent = `${match.half}T ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const a = match.aim;
  $('timer').hidden = !a;
  radar();
  if (a) ($('timer').firstElementChild as HTMLElement).style.width = `${(1 - a.t / AIM.max) * 100}%`;
  if (!match.human[0]) return;
  const pad = controls.usingPad, act = match.active[0];
  const k = (key: string, b: string, t: string) => `<span><kbd>${pad ? b : key}</kbd>${t}</span>`;
  const mine = match.owner === act || match.receiver === act || match.piece?.team === 0 || (match.owner < 0 && match.lastTouch === 0);
  const me = match.players[act], breath = me && me.spent > 0 ? 'senza fiato' : me && me.tired > 0 ? 'scatto (ultimo)' : 'scatto';
  const near = act >= 0 && match.goalDist(match.players[act], 0) < AIM.range;
  const h = a ? k('WASD', 'Stick', 'mira') + k('J', 'LB', 'effetto a sinistra') + k('L', 'RB', 'effetto a destra') + k('K', 'B', 'rilascia per tirare')
    : mine ? k('H', 'Y', 'dribbling') + k('J', 'A', 'passa, tieni per il cross') + k('K', 'B', near ? 'tira, tieni per mirare' : 'tira') + k('L', 'RT', breath)
    : k('H', 'Y', 'cambia') + k('J', 'A', 'contrasto') + k('K', 'B', 'scivolata') + k('L', 'RT', breath);
  if (h !== shown) $('hint').innerHTML = shown = h;
}

let frozen = false; // tests drive time by hand
function frame(now: number) {
  if (frozen) return;
  requestAnimationFrame(frame);
  view.pace((now - last) / 1000);
  advance(Math.min(0.05, (now - last) / 1000));
  last = now;
}

function advance(dt: number, draw = true) {
  const input = controls.read(!!match.aim);
  spin(dt);
  if (state !== 'pause') {
    const hold = Math.min(freeze, dt); freeze -= hold;
    acc += (dt - hold) * match.timescale;
    while (acc >= DT) {
      acc -= DT;
      view.snapshot();
      const aiming = !!match.aim;
      match.step([match.human[0] ? input : null, null]);
      if (!aiming && match.aim) { controls.muteCurl(); acc *= AIM.timescale; }
      events();
    }
    if (match.phase === 'end') {
      if (state !== 'play') match = demo();
      else {
        const [a, b] = match.score, s = match.stats[0], human = match.human[0];
        state = 'menu';
        menu(human ? (a > b ? 'Vittoria!' : a < b ? 'Sconfitta' : 'Pareggio') : 'Finita',
          `${KITS[0].name} ${a} - ${b} ${KITS[1].name}. Tiri ${s.shots} a ${match.stats[1].shots}, dribbling ${s.skills}, palle rubate ${s.steals}.`);
        match = demo(); $('score').hidden = $('radar').hidden = true;
      }
    }
  }
  sound.mood(state === 'play' ? Math.max(0, Math.abs(match.ball.p.x) / PITCH.hx - 0.35) * 1.4 : 0);
  view.render(state === 'pause' ? 1 : acc / DT, state === 'pause' ? 0 : dt, draw);
  if (state === 'play') hud();
}

declare global { interface Window { game: unknown } }
/** Console and test hook. */
window.game = { get match() { return match; }, view, start, table, get state() { return state; }, get sheets() { return sheets; }, advance, freeze: () => { frozen = true; } };
requestAnimationFrame((n) => { last = n; frame(n); });
