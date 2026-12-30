# Classic Cup 27

Prototipo di calcio arcade in vero 3D per browser: 11 contro 11, due tempi da 2 minuti.
Fisica realistica per la palla, giocatori volutamente arcade.

```bash
npm install
npm run dev        # gioco in locale
npm test           # fisica, dribbling, tiro, regole
npm run simulate   # partite CPU contro CPU senza grafica, con statistiche medie
npm run build      # un solo file: dist/index.html
```

`npm run simulate -- 40 2` gioca 40 partite a livello Difficile (0 Facile, 1 Normale, 2 Difficile).

## Comandi

| Azione | Tastiera | Gamepad |
|---|---|---|
| Movimento | WASD o frecce | Stick |
| Dribbling, in difesa cambio giocatore | H | Y |
| Passaggio; tenuto premuto: cross, lancio, pallonetto. In difesa contrasto | J | A (cross anche X) |
| Tiro; tenuto premuto entro 25 m: mira. In difesa scivolata | K | B |
| Scatto: un tocco, pochi passi in direzione bloccata; con la palla la allunga davanti a sé. Dopo uno scatto il fiato è corto: un secondo si può fare subito, ma poi il giocatore resta piegato e lento per quasi 3 secondi | L | RT |
| Effetto durante la mira | J e L | LB e RB |
| Pausa / audio | Esc / M | Start / - |

Il dribbling dipende dalla direzione rispetto alla corsa: avanti = colpo di tacco sopra la testa,
di lato = sterzata, indietro = suola, nessuna = doppio passo. L'anello tratteggiato indica il compagno a cui andrà il passaggio (arancione: rischio di intercetto)
nella direzione scelta; se lì non c'è nessuno, la palla va nello spazio. Tiro o passaggio premuti mentre la
palla è in arrivo diventano colpo al volo o di testa.

## Struttura

- `src/sim`: simulazione a passo fisso (120 Hz), riproducibile dal seme, senza DOM né Three.js.
  `ball.ts` fisica della palla, `match.ts` regole e azioni, `ai.ts` IA, `constants.ts` valori da tarare.
- `src/render`: `view.ts` scena e camere, `figure.ts` giocatori procedurali con IK, `stadium.ts` stadio.
- `src/controls.ts`, `src/audio.ts`, `src/main.ts`: input, suoni sintetizzati, ciclo di gioco e HUD.

## Parametri dei giocatori

`src/sim/attrs.ts` definisce velocità, tenuta di palla, tiro e difesa per ogni posizione (1 = nella media). Ogni
giocatore ne ha una copia propria in `player.attr`, modificata dalle caratteristiche della squadra.

## Coppa del Caso

Prima della partita i dadi assegnano 15 punti a ogni squadra, da 0 a 5 per caratteristica (`src/sim/sheet.ts`). Tutte
le combinazioni sono ugualmente probabili. L'avversario si vede subito; i propri dadi si possono ritirare tre volte e
vale sempre l'ultimo lancio.

| Caratteristica | Effetto |
| --- | --- |
| Attacco | tenere palla quando un difensore la contrasta, precisione e potenza del tiro, inserimenti |
| Difesa | vincere i contrasti, non abboccare alle finte, tuffo del portiere |
| Velocità | corsa, durata dello scatto, recupero del fiato |
| Teamwork | precisione dei passaggi, compagni più svelti a smarcarsi e coprire |
| Tecnica | finte, superare chi è solo sulla strada, corsa palla al piede, controllo |

Un contrasto in piedi riesce all'attaccante con probabilità `50% + 10% × (attacco − difesa)`, tra 20% e 80%, con pochi
punti in più o in meno secondo il ruolo. La scivolata non tira dadi: se prende la palla la porta via. Una squadra con
tutti 3 gioca esattamente con i valori di base. `WORTH` dice quanto vale ogni punto; la taratura è in corso.

## Uccellini

Ogni tanto uno stormo di dieci uccelli attraversa il campo in un'unica direzione, con l'ultimo che arranca
(`src/sim/birds.ts`). Compare sul radar prima di entrare nell'inquadratura. Solo i palloni sopra i 2,4 m
(`FLOCK.clear`) possono colpirne uno: la palla perde velocità e cambia direzione, l'uccello cade e due barellieri lo
portano a bordo campo. Se lo stormo è in ritardo aspetta un rinvio o un corner, quando la palla volerà alta. Un pallone
colpisce al massimo un uccello.

## Arbitro

`src/sim/referee.ts`. Segue l'azione in diagonale, dietro la palla e di lato, e ogni tanto si avvicina, ma resta
sempre a qualche metro dalla palla e indietreggia se gli viene incontro. È un corpo vero: la palla gli rimbalza addosso e chi corre lo urta. Un colpo forte alle spalle lo mette KO per cinque
secondi, una scivolata lo fa rotolare dal dolore. Il gioco non si ferma. Distanze, soglie e durate sono in `REF`.

## Stile grafico

I giocatori sono disegnati come un cartone animato (`src/render/toon.ts`): toni netti, pieghe sulle maglie, contorno a
china, volti dipinti in 2D. Le pose vengono tenute circa 0,075 s (`HOLD` in `src/render/figure.ts`), tranne all'inizio
di un gesto e quando il piede tocca la palla.

Una partita dura un pomeriggio: `setSun` in `src/render/light.ts` muove il sole dal calcio d'inizio al fischio finale e
con lui colori, ombre e l'ombra della tribuna, calcolata per ogni pixel senza disegnare la tribuna. Il pubblico segue la palla con la testa, tranne chi chiacchiera col vicino o guarda gli uccelli. Il prato è dipinto
una sola volta all'avvio (`src/render/stadium.ts`). Se il computer non regge, `View.pace` abbassa la risoluzione.

Le altre idee decise ma non ancora realizzate sono in `DA-FARE.md`.

## Meteo (deciso, da fare)

Riferimento visivo in `mockup/`. Al massimo un cambio di meteo a partita, annunciato; la neve è una partita a sé.
Il meteo agisce sulla palla e non sulla corsa: i giocatori hanno i tacchetti.

| Terreno | Palla |
| --- | --- |
| Pozze | si ferma |
| Neve | si ferma, palla arancione |
| Fango | rallenta di più che sull'erba |
| Ghiaccio | non si ferma mai |
