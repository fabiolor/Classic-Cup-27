import { AIM, DT, PITCH } from './sim/constants';
import { Match, MatchOptions } from './sim/match';
import { LEVELS } from './sim/types';
import type { RefKind } from './sim/referee';
import type { Plan } from './sim/weather';
import { REROLLS, STATS, Sheet, TOP, draw, duel, even } from './sim/sheet';
import { NAMES, list, web } from './sheets';
import * as log from './log';
import { View, KITS } from './render/view';
import { Controls } from './controls';
import { Sound } from './audio';
import type { Mood } from './commentary';

import { LOGO, ready } from './art';
import { nameOf } from './names';

await ready;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = new View($<HTMLCanvasElement>('c'));
const controls = new Controls(), sound = new Sound();
let level = 1, state: 'menu' | 'draw' | 'log' | 'board' | 'play' | 'pause' | 'tune' = 'menu', acc = 0, last = performance.now();
let match = demo();

function demo() {
  const m = new Match({ human: [false, false], seed: Date.now() & 0xffff, sheets: [draw(Math.random), draw(Math.random)] });
  view.setMatch(m);
  return m;
}

// ---------------------------------------------------------------- the draw

const COLOURS = ['#2f86ff', '#ff4455'];
let sheets: [Sheet, Sheet] = [draw(Math.random), draw(Math.random)], left = REROLLS, solo = true;
let choice: Pick<MatchOptions, 'referee' | 'weather'> = {}; // what is set by hand in the trial instead of being drawn
let changed = false; // this match had its characteristics altered during play
let trial = false; // characteristics set by hand instead of drawn, to feel what each one does
let rolling: { t: number; sides: number[] } | null = null;

/** The one number worth knowing before kick-off: attack here against defence over there. */
const odds = (i: 0 | 1) => (rolling ? '&nbsp;' : `Contrastato, tiene palla il ${Math.round(duel(sheets[i].attack, sheets[1 - i].defence) * 100)}% delle volte`);
const side = (i: number, v: number[]) => { $(`w${i}`).innerHTML = `<h2>${KITS[i].name}${solo && i === 0 ? ' (tu)' : ''}</h2>${web(v, COLOURS[i])}<p>${odds(i as 0 | 1)}</p>${trial || state === 'tune' ? knobs(i as 0 | 1) : ''}`; };
const knobs = (i: 0 | 1) => `<div class="tune">${STATS.map((k) => {
  const n = sheets[i][k], b = (by: number, t: string) => `<button data-t="${i},${k},${by}" aria-label="${NAMES[k]} ${KITS[i].name}: ${by > 0 ? 'aumenta' : 'diminuisci'}"${n + by < 0 || n + by > TOP ? ' disabled' : ''}>${t}</button>`;
  return `<span><b>${NAMES[k]}</b>${b(-1, '−')}${b(1, '+')}</span>`;
}).join('')}<span><b>Totale ${list(sheets[i]).reduce((a, v) => a + v, 0)}</b></span></div>`;
$('webs').onclick = (e) => {
  const at = (e.target as HTMLElement).dataset.t; if (!at || !(trial || state === 'tune')) return;
  const [i, k, by] = at.split(',') as [string, keyof Sheet, string], s = sheets[+i];
  s[k] = Math.min(TOP, Math.max(0, s[k] + Number(by)));
  tuned(); (document.querySelector<HTMLButtonElement>(`[data-t="${at}"]:not(:disabled)`) ?? $('kick')).focus();
};
const TRIAL = 'coppa-del-caso-prova';
function tuned() {
  side(0, list(sheets[0])); side(1, list(sheets[1]));
  if (state === 'tune') { match.tune(sheets); changed = true; return; }
  try { localStorage.setItem(TRIAL, JSON.stringify(sheets)); } catch { /* not remembered */ }
}
/** Special pause: the characteristics of both teams, changed on the fly. */
function tuning() {
  if (state === 'play' && match.phase !== 'end') {
    state = 'tune'; $('draw').hidden = false; $('hint').hidden = $('timer').hidden = true;
    stage(); side(0, list(sheets[0])); side(1, list(sheets[1])); labels(); $('kick').focus();
  } else if (state === 'tune') {
    state = 'play'; $('draw').hidden = true; $('hint').hidden = !match.human[0]; controls.swallow(); ($('kick') as HTMLButtonElement).blur();
  }
}
/** Teams as last set by hand, or straight 3s. */
function tryOut() {
  sound.start(); trial = solo = true; state = 'draw'; rolling = null;
  sheets = [even(), even()];
  try {
    const v = JSON.parse(localStorage.getItem(TRIAL) ?? 'null');
    for (const i of [0, 1]) for (const k of STATS) if (Number.isInteger(v?.[i]?.[k])) sheets[i][k] = Math.min(TOP, Math.max(0, v[i][k]));
  } catch { /* start from 3s */ }
  $('menu').hidden = true; $('draw').hidden = false; stage(); tuned(); labels(); $('kick').focus();
}
/** Referee and weather are drawn too, unless set by hand in the trial. */
const JUDGES: Record<RefKind, [string, string]> = {
  normal: ['Ennio Regolini', 'nella norma'], fit: ['Furio Scattini', 'superallenato, corre più di voi'], fat: ['Gino Trippa', 'sempre stanco, sempre in mezzo'],
};
const SKIES: Record<Plan, [string, string]> = { // before kick-off, and when it changes
  sun: ['Sole', ''], 'sun-rain': ['Sole, ma arrivano nuvole', 'Piove!'], rain: ['Pioggia: occhio alle pozze', ''],
  'rain-mud': ['Pioggia, poi schiarite', 'Smette di piovere: ora è fango!'], 'rain-ice': ['Pioggia e molto freddo', 'Gela tutto!'], snow: ['Neve, pallone arancione', ''],
};
const SKY: Record<Plan, string> = { sun: 'Sole', 'sun-rain': 'Da sole a pioggia', rain: 'Pioggia', 'rain-mud': 'Da pioggia a fango', 'rain-ice': 'Da pioggia a ghiaccio', snow: 'Neve' };
const option = (v: string, t: string, on: boolean) => `<option value="${v}"${on ? ' selected' : ''}>${t}</option>`;
function choosers() {
  $('pick').innerHTML = `<label>Arbitro <select id="pr">${option('', 'A caso', !choice.referee)}${(Object.keys(JUDGES) as RefKind[]).map((k) => option(k, `${JUDGES[k][0]}, ${JUDGES[k][1].split(',')[0]}`, choice.referee === k)).join('')}</select></label>
    <label>Meteo <select id="pw">${option('', 'A caso', !choice.weather)}${(Object.keys(SKIES) as Plan[]).map((k) => option(k, SKY[k], choice.weather === k)).join('')}</select></label>`;
}
$('pick').onchange = () => { choice = { referee: ($<HTMLSelectElement>('pr').value || undefined) as RefKind | undefined, weather: ($<HTMLSelectElement>('pw').value || undefined) as Plan | undefined }; $('kick').focus(); };
let introT = 0;
function intro() {
  const [name, how] = JUDGES[match.referee.kind];
  $('intro').innerHTML = `<b>${SKIES[match.weather.plan][0]}</b><span>Arbitra ${name}: ${how}</span>`; $('intro').hidden = false;
  clearTimeout(introT); introT = window.setTimeout(() => { $('intro').hidden = true; }, 6000);
}
const stage = () => { $('draw').classList.toggle('trial', trial || state === 'tune'); $('pick').hidden = !trial || state === 'tune'; if (!$('pick').hidden) choosers(); if (state === 'tune' || trial) $('dt').textContent = trial && state !== 'tune' ? 'Prova squadre' : 'Cambio al volo'; else $('dt').innerHTML = LOGO; };
/** Opponents are on the table from the start: whether to throw again is a choice, not a blind bet. */
function table(human: boolean) {
  sound.start();
  trial = false; stage(); solo = human; left = human ? REROLLS : 0; state = 'draw';
  $('menu').hidden = true; $('draw').hidden = false;
  throwDice([0, 1]);
}
function throwDice(sides: number[]) {
  for (const i of sides) { sheets[i] = draw(Math.random); $(`w${i}`).classList.remove('land'); }
  rolling = { t: 0, sides };
  labels();
}
function reroll() {
  if (state === 'tune' || (trial && state === 'draw')) { sheets = [even(), even()]; tuned(); return; }
  if (state === 'draw' && !rolling && left > 0) { left--; throwDice([0]); }
}
function labels() {
  const pad = controls.usingPad, key = (k: string, b: string) => `<kbd>${pad ? b : k}</kbd>`;
  ($('roll') as HTMLButtonElement).disabled = !!rolling || left < 1; $('roll').hidden = !solo && state !== 'tune';
  $('roll').innerHTML = left ? `${key('H', 'Y')} Ritira i dadi (${left})` : 'Dadi finiti';
  if (trial || state === 'tune') { ($('roll') as HTMLButtonElement).disabled = false; $('roll').innerHTML = `${key('H', 'Y')} Tutti a 3`; }
  $('kick').innerHTML = `${key('J', 'A')} ${state === 'tune' ? 'Riprendi' : 'In campo'}`;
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
$('kick').onclick = () => { if (state === 'tune') tuning(); else if (state === 'draw' && !rolling) start(solo); };

function start(human: boolean) {
  sound.start(); controls.swallow(); $('draw').hidden = true;
  match = new Match({ human: [human, false], level: LEVELS[level], seed: Date.now() & 0xffffff, sheets, ...(trial ? choice : {}) });
  view.setMatch(match); sound.begin();
  state = 'play'; acc = 0; changed = false; scorers = [];
  $('menu').hidden = true; $('score').hidden = $('radar').hidden = $('tags').hidden = false; $('hint').hidden = !human;
  ($('go') as HTMLButtonElement).blur(); intro();
}

function menu(title: string, sub: string, resume = false) {
  if (title === HOME[0]) $('ttl').innerHTML = LOGO; else $('ttl').textContent = title; $('sub').textContent = sub;
  $('go').textContent = resume ? 'Riprendi' : 'Gioca';
  $('watch').textContent = resume ? 'Abbandona la partita' : 'Guarda CPU contro CPU';
  $('extra').hidden = resume;
  $('menu').hidden = false; $('intro').hidden = $('hint').hidden = true; $('timer').hidden = true;
  $('go').focus();
}
const HOME = ['Coppa del Caso', 'Le squadre le decidono i dadi. Attacchi sempre verso destra.'] as const;
$('ttl').innerHTML = LOGO;

// ---------------------------------------------------------------- the log

function book() {
  const v = log.all(), n = v.length, count = (f: (d: number) => boolean) => v.filter((e) => f(e.score[0] - e.score[1])).length;
  const signed = (x: number) => (x > 0 ? '+' : '') + x.toFixed(1).replace('.', ',');
  state = 'log'; $('menu').hidden = true; $('log').hidden = false; $('ltext').hidden = true;
  $('lcopy').textContent = 'Copia i dati'; $('lwipe').textContent = 'Cancella tutto'; $('lcopy').hidden = $('lwipe').hidden = !n;
  $('lsum').textContent = n
    ? `${n} ${n === 1 ? 'partita' : 'partite'}: ${count((d) => d > 0)} vinte, ${count((d) => d === 0)} pari, ${count((d) => d < 0)} perse. Gol ${v.reduce((s, e) => s + e.score[0], 0)} a ${v.reduce((s, e) => s + e.score[1], 0)}.${log.kept ? '' : ' Questo browser non permette di salvare: il registro si perde chiudendo la pagina.'}`
    : 'Ancora nessuna partita. Qui finiscono quelle giocate da te fino al fischio finale, salvate solo in questo browser.';
  const cell = (i: number, lo: number, hi: number) => { const a = log.average(v, i, lo, hi); return `<td>${a.n ? `${signed(a.diff)} <small>(${a.n})</small>` : '–'}</td>`; };
  const esc = (t: unknown) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  $('lbody').innerHTML = n ? `<h2>Differenza reti media secondo le tue caratteristiche</h2><p>Tra parentesi le partite. Sotto le 30 per casella è ancora in gran parte caso.</p>
    <div class="wide"><table><tr><th></th><th>Da 0 a 2</th><th>3</th><th>Da 4 a 5</th></tr>${STATS.map((k, i) => `<tr><td>${NAMES[k]}</td>${cell(i, 0, 2)}${cell(i, 3, 3)}${cell(i, 4, 5)}</tr>`).join('')}</table></div>
    <h2>Ultime partite</h2><p>Caratteristiche in ordine: ${STATS.map((k) => NAMES[k].toLowerCase()).join(', ')}.</p>
    <div class="wide"><table><tr><th>Quando</th><th>Risultato</th><th>Tu</th><th>Avversario</th><th>Tiri</th><th>Possesso</th><th>Livello</th><th>Meteo</th></tr>${v.slice(-30).reverse().map((e) => `<tr><td>${esc(e.at)}</td><td>${esc(e.score.join(' - '))}</td><td>${esc(e.mine.join(' '))}</td><td>${esc(e.theirs.join(' '))}</td><td>${esc(e.shots.join(' a '))}</td><td>${esc(e.possession)}%</td><td>${esc(e.level)}${e.trial ? ', prova' : ''}${e.changed ? ', cambiate in corsa' : ''}</td><td>${esc(SKY[(e.weather ?? 'sun') as Plan] ?? '')}</td></tr>`).join('')}</table></div>` : '';
  $('lback').focus();
}
// ---------------------------------------------------------------- the sound board

const VOICES: [string, Mood, number][] = [['Giro palla', 'chat', 0], ['Si avvicina', 'rise', 0.35], ['In area', 'rise', 1], ['Tiro', 'shot', 1], ['Gol', 'goal', 1], ['Palo, parata, fuori', 'ooh', 1], ['Fallo', 'angry', 1], ['Arbitro KO, uccellino', 'laugh', 1], ['Sorpresa', 'gasp', 1], ['Passaggio', 'pass', 0.3], ['Lancio lungo', 'long', 0.3], ['Palla rubata', 'steal', 0.3], ['Dribbling', 'solo', 0.5], ['Risultato', 'score', 0], ['Inizio partita', 'hello', 1], ['Fine partita', 'end', 1]];
const NOISES: [string, [string, string][]][] = [
  ['Pubblico', [['Brusio', 'calm'], ['Azione pericolosa', 'hot'], ['Coro', 'chant-1'], ['Coro con mani', 'chant-2'], ['Boato del gol', 'roar'], ['Delusione', 'ooh'], ['Fischi', 'boo'], ['Risate', 'laugh'], ['Sussulto', 'gasp'], ['Applausi', 'clap']]],
  ['Campo', [['Tocco', 'touch'], ['Passaggio', 'kick'], ['Tiro forte', 'boot'], ['Rimbalzo', 'bounce'], ['Palo', 'post'], ['Rete', 'net'], ['Parata', 'glove'], ['Contrasto', 'tackle'], ['Scivolata', 'slide'], ['Scatto', 'run'], ['Fiatone', 'pant'], ['Fischio', 'whistle'], ['Fischio lungo', 'longwhistle']]],
  ['Meteo e imprevisti', [['Pioggia', 'rain'], ['Tuono', 'thunder'], ['Pozza', 'splash'], ['Fango', 'squish'], ['Ghiaccio', 'ice'], ['Stormo', 'flock'], ['Uccellino colpito', 'squawk'], ['Arbitro a terra', 'fall'], ['Pancia dell\'arbitro', 'boing'], ['Cuore durante la mira', 'heart']]],
];
function board() {
  sound.start(); state = 'board'; $('menu').hidden = true; $('board').hidden = false;
  const row = (t: string, b: string) => `<h2>${t}</h2><div class="row">${b}</div>`;
  $('bbody').innerHTML = row('Telecronaca', `<button class="lv" data-p aria-pressed="true">${sound.plain ? 'Voce: solo vocali' : 'Voce: parole intere'}</button>` + VOICES.map(([t], i) => `<button class="lv" data-v="${i}">${t}</button>`).join('')) + NOISES.map(([t, l]) => row(t, l.map(([n, k]) => `<button class="lv" data-s="${k}">${n}</button>`).join(''))).join('');
  $('bback').focus();
}
$('sounds').onclick = board;
$('bbody').onclick = (e) => {
  const d = (e.target as HTMLElement).dataset;
  if (d.p !== undefined) { sound.plain = !sound.plain; (e.target as HTMLElement).textContent = sound.plain ? 'Voce: solo vocali' : 'Voce: parole intere'; switches(); sound.say(sound.commentary.line('pass', 0.3)); }
  if (d.s) sound.try(d.s);
  if (d.v) { const [, mood, heat] = VOICES[+d.v]; sound.say(sound.commentary.line(mood, heat)); }
};
$('bback').onclick = () => { sound.stopSample(); state = 'menu'; $('board').hidden = true; menu(...HOME); };
/** Sound and commentary, on or off, remembered. */
const EARS = 'coppa-del-caso-audio';
function switches() {
  for (const [id, t, off] of [['all', 'Audio', sound.muted], ['talk', 'Telecronaca', sound.mute]] as [string, string, boolean][]) { $(id).textContent = `${t}: ${off ? 'no' : 'sì'}`; $(id).setAttribute('aria-pressed', String(!off)); }
  try { localStorage.setItem(EARS, JSON.stringify([sound.muted, sound.mute, sound.plain])); } catch { /* not remembered */ }
}
try { const v = JSON.parse(localStorage.getItem(EARS) ?? '[]'); sound.muted = v[0] === true; sound.mute = v[1] === true; sound.plain = v[2] === true; } catch { /* both on */ }
$('all').onclick = () => { sound.toggle(); switches(); };
$('talk').onclick = () => { sound.hush(); switches(); };
switches();

$('book').onclick = book;
$('trial').onclick = tryOut;
$('lback').onclick = () => { state = 'menu'; $('log').hidden = true; menu(...HOME); };
$('lcopy').onclick = async () => {
  const text = log.csv(log.all());
  try { await navigator.clipboard.writeText(text); $('lcopy').textContent = 'Copiati'; } catch {
    const t = $<HTMLTextAreaElement>('ltext'); t.hidden = false; t.value = text; t.focus(); t.select(); $('lcopy').textContent = 'Copia da qui sotto';
  }
};
$('lwipe').onclick = () => { if ($('lwipe').textContent === 'Cancella tutto') $('lwipe').textContent = 'Sicuro? Premi ancora'; else { log.clear(); book(); } };

function toggle() {
  if (state === 'play') { state = 'pause'; menu('Pausa', `${KITS[0].name} ${match.score[0]} - ${match.score[1]} ${KITS[1].name}.${netted()}`, true); }
  else if (state === 'pause') { state = 'play'; $('menu').hidden = true; $('hint').hidden = !match.human[0]; }
}
$('go').onclick = () => (state === 'pause' ? toggle() : table(true));
$('watch').onclick = () => {
  if (state !== 'pause') return table(false);
  sound.shut(); state = 'menu'; match = demo(); $('score').hidden = $('radar').hidden = $('tags').hidden = true; menu(...HOME);
};
controls.onKey = (k) => {
  if (k === 'KeyO') { tuning(); return; }
  if (state === 'tune') {
    if (k === 'KeyH' || k === 'PadY') reroll();
    if (k === 'KeyJ' || k === 'PadA' || k === 'Escape') tuning();
    return;
  }
  if (state === 'draw') {
    if (k === 'KeyH' || k === 'PadY') reroll();
    if (k === 'KeyJ' || k === 'PadA') $('kick').click();
    if (k === 'Escape') { state = 'menu'; rolling = null; $('draw').hidden = true; menu(...HOME); }
    return;
  }
  if (state === 'board') { if (k === 'Escape') $('bback').click(); return; }
  if (state === 'log') { if (k === 'Escape' || k === 'PadA') $('lback').click(); return; }
  if (k === 'Escape' || k === 'KeyP') toggle();
  if (k === 'KeyM') { sound.toggle(); switches(); }
  if (k === 'KeyN') { sound.hush(); switches(); }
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
function say(text: string, long = false, small = false, under = '') {
  const m = $('msg');
  m.className = ''; void m.offsetWidth;
  m.textContent = text; if (under) m.append(Object.assign(document.createElement('small'), { textContent: under })); m.className = (long ? 'on long' : 'on') + (small ? ' small' : '');
  clearTimeout(msgT);
  msgT = window.setTimeout(() => (m.className = ''), long ? 3400 : 1500);
}

/** Goals of the match in play, in order; -1 is an own goal. */
let scorers: { id: number; team: 0 | 1 }[] = [];
const netted = () => {
  const by = new Map<string, number>(); for (const g of scorers) { const k = g.id >= 0 ? nameOf(g.id).last : `autorete (${KITS[g.team].name})`; by.set(k, (by.get(k) ?? 0) + 1); }
  return by.size ? ` Gol di ${[...by].map(([k, n]) => (n > 1 ? `${k} ${n}` : k)).join(', ')}.` : '';
};

let freeze = 0; // impact frame: the picture stands still for a blink when a big shot is struck
const PIECES: Record<string, string> = { corner: 'Corner!', freekick: 'Punizione', penalty: 'Rigore!', goalkick: '', kickin: '', kickoff: '' };
function events() {
  for (const e of match.events) {
    if (state === 'play') sound.play(e, match);
    if (e.kind === 'placed') view.cut();
    if (e.kind === 'shot') view.struck(e.power === 1);
    if (e.kind === 'shot' && e.power === 1) { view.aimedShot(); freeze = 0.07; }
    if (e.kind === 'splash') view.splash(e.power!);
    if (e.kind === 'save') view.bang(1.2);
    if (e.kind === 'bird') { view.birdHit(); freeze = 0.06; }
    if (e.kind === 'ref' && e.text !== 'bump' && e.text !== 'belly') { view.floored(); freeze = 0.06; }
    if (e.kind === 'goal') view.goal();
    if (e.kind === 'post') { view.hitPost(); view.bang(1.4); }
    if (state !== 'play') continue;
    if (e.kind === 'goal') { scorers.push({ id: e.id ?? -1, team: e.team as 0 | 1 }); say('GOL!', true, false, e.id! >= 0 ? nameOf(e.id!).last : 'Autorete'); }
    if (e.kind === 'post' && match.phase === 'play') say('Palo!'); // not when the ball is already dead or in
    if (e.kind === 'ref' && e.text === 'ko') say('Arbitro KO!', false, true);
    if (e.kind === 'ref' && e.text === 'belly' && match.human[0] && e.id === match.active[0]) say('Rimbalzato sull\'arbitro!', false, true);
    if (e.kind === 'ref' && e.text === 'roll') say('Arbitro falciato!', false, true);
    if (e.kind === 'bird') say('Povero uccellino!', false, true);
    if (e.kind === 'weather') say(SKIES[match.weather.plan][1], true, true);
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

/** Names on screen: on the left the man under control, on the right the opponent on the ball. */
const tagged = ['', ''];
function tags() {
  const own = match.owner >= 0 ? match.players[match.owner] : null, mine = match.human[0] ? match.players[match.active[0]] : own?.team === 0 ? own : null, foe = own?.team === 1 ? own : match.guard ? match.players[match.aim?.id ?? match.lastKicker] : null;
  [mine, foe?.team === 1 ? foe : null].forEach((p, i) => {
    const t = p ? `<b>${p.num}</b><span>${nameOf(p.id).last}</span>` : '';
    if (t !== tagged[i]) { tagged[i] = t; $(`tag${i}`).hidden = !t; if (t) $(`tag${i}`).innerHTML = t; }
  });
}

let shown = '';
function hud() {
  const left = Math.max(0, Math.ceil(match.halfSeconds - match.time));
  $('sc').textContent = `${match.score[0]} - ${match.score[1]}`;
  $('ck').textContent = `${match.half}T ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  tags();
  const a = match.aim;
  $('timer').hidden = !a || !!a.plot;
  radar();
  if (a) ($('timer').firstElementChild as HTMLElement).style.width = `${(1 - a.t / AIM.max) * 100}%`;
  if (!match.human[0]) return;
  const pad = controls.usingPad, act = match.active[0];
  const k = (key: string, b: string, t: string) => `<span><kbd>${pad ? b : key}</kbd>${t}</span>`;
  const mine = match.owner === act || match.receiver === act || match.piece?.team === 0 || (match.owner < 0 && match.lastTouch === 0);
  const me = match.players[act], breath = me && me.spent > 0 ? 'senza fiato' : me && me.tired > 0 ? 'scatto (ultimo)' : 'scatto';
  const near = act >= 0 && match.canAim(match.players[act]);
  const h = match.guard ? k('A D', 'Stick', 'sposta il portiere') + k('K', 'B', 'tuffati verso la direzione che tieni')
    : a ? k('WASD', 'Stick', 'mira') + k('J', 'LB', 'effetto a sinistra') + k('L', 'RB', 'effetto a destra') + k('K', 'B', 'rilascia per tirare')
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
  const input = controls.read(!!match.aim), halted = state === 'pause' || state === 'tune';
  spin(dt);
  if (!halted) {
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
        if (human) log.add(match, sheets, trial, trial ? 0 : REROLLS - left, changed);
        state = 'menu';
        menu(human ? (a > b ? 'Vittoria!' : a < b ? 'Sconfitta' : 'Pareggio') : 'Finita',
          `${KITS[0].name} ${a} - ${b} ${KITS[1].name}. Tiri ${s.shots} a ${match.stats[1].shots}, dribbling ${s.skills}, palle rubate ${s.steals}.${netted()}`);
        match = demo(); $('score').hidden = $('radar').hidden = $('tags').hidden = true;
      }
    }
  }
  sound.update(state === 'play' || halted ? match : null, dt, halted);
  view.render(halted ? 1 : acc / DT, halted ? 0 : dt, draw);
  if (state === 'play') hud();
}

declare global { interface Window { game: unknown } }
/** Console and test hook. */
window.game = { sound, get match() { return match; }, view, start, table, get state() { return state; }, get sheets() { return sheets; }, force(c: typeof choice) { trial = true; choice = c; }, advance, freeze: () => { frozen = true; } };
requestAnimationFrame((n) => { last = n; frame(n); });
