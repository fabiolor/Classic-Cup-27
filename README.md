# Coppa del Caso

Prototipo di calcio arcade in vero 3D per browser: 11 contro 11, due tempi da 2 minuti.
Fisica realistica per la palla, giocatori volutamente arcade.

```bash
npm install
npm run dev        # gioco in locale
npm test           # fisica, dribbling, tiro, regole
npm run simulate   # partite CPU contro CPU senza grafica, con statistiche medie
npm run build      # un solo file: dist/index.html
```

Tutte le regole di gioco sono in `LOGICHE.md`; le istruzioni per chi lavora sul codice in `AGENTS.md`.

`npm run balance -- 1200 human` misura quanto vale ogni caratteristica delle squadre.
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
| Pausa / audio / sola telecronaca | Esc / M / N | Start / - / - |
| Cambiare le caratteristiche delle squadre durante la partita | O | Select |

Il dribbling dipende dalla direzione rispetto alla corsa: avanti = colpo di tacco sopra la testa,
di lato = sterzata, indietro = suola, nessuna = doppio passo. L'anello tratteggiato indica il compagno a cui andrà il passaggio (arancione: rischio di intercetto)
nella direzione scelta; se lì non c'è nessuno, la palla va nello spazio. Tiro o passaggio premuti mentre la
palla è in arrivo diventano colpo al volo o di testa.

## Struttura

- `src/sim`: simulazione a passo fisso (120 Hz), riproducibile dal seme, senza DOM né Three.js.
  `ball.ts` fisica della palla, `match.ts` regole e azioni, `ai.ts` IA, `constants.ts` valori da tarare.
- `src/render`: `view.ts` scena e camere, `figure.ts` giocatori procedurali con IK, `stadium.ts` stadio, `ground.ts` campo e meteo.
- `src/controls.ts`, `src/main.ts`: input, ciclo di gioco e HUD.
- `src/audio.ts`, `src/commentary.ts`, `src/voice.ts`, `src/sounds`: suoni, telecronaca e voce. Vedi `SUONI.md`.

## Parametri dei giocatori

`src/sim/attrs.ts` definisce velocità, tenuta di palla, tiro e difesa per ogni posizione (1 = nella media). Ogni
giocatore ne ha una copia propria in `player.attr`, modificata dalle caratteristiche della squadra.

## Coppa del Caso

Prima della partita i dadi assegnano 15 punti a ogni squadra, da 0 a 5 per caratteristica (`src/sim/sheet.ts`). Tutte
le combinazioni sono ugualmente probabili. L'avversario si vede subito; i propri dadi si possono ritirare tre volte e
vale sempre l'ultimo lancio.

Cosa cambia ogni caratteristica, le probabilità dei contrasti e i pesi sono in `LOGICHE.md`.

## Giocatori

I 22 giocatori hanno un nome inventato e sempre uguale, legato al ruolo (`src/names.ts`): Traversa fa l'attaccante, Muraglia
il difensore. Il cognome compare nella targhetta in basso, sotto "GOL!" e tra i marcatori, e lo dice il telecronista.
Un tiro deviato resta di chi ha tirato; negli altri casi è autorete.

## Uccellini

Ogni tanto uno stormo di dieci uccelli attraversa il campo in un'unica direzione, con l'ultimo che arranca
(`src/sim/birds.ts`). Compare sul radar prima di entrare nell'inquadratura. Solo i palloni sopra i 2,4 m
(`FLOCK.clear`) possono colpirne uno: la palla perde velocità e cambia direzione, l'uccello cade e due barellieri lo
portano a bordo campo. Se lo stormo è in ritardo aspetta un rinvio o un corner, quando la palla volerà alta. Un pallone
colpisce al massimo un uccello.

## Arbitro

`src/sim/referee.ts`. Segue l'azione in diagonale, dietro la palla e di lato, e ogni tanto si avvicina, ma resta
sempre a qualche metro dalla palla e indietreggia se gli viene incontro. Ne esistono tre, uno a partita: normale,
superallenato e grasso (`REFS`; tabella in `LOGICHE.md`). È un corpo vero: la palla gli rimbalza addosso e chi corre lo urta. Un colpo forte alle spalle lo mette KO per cinque
secondi, una scivolata lo fa rotolare dal dolore. Il gioco non si ferma. Distanze, soglie e durate sono in `REF`.

## Stile grafico

Logo e icona (`src/art/`) sono disegnati da `scripts/logo.py`: un dado con i manici e il piede di una coppa, che nel logo
fa da ultima "O". Le lettere sono tracciati, quindi non dipendono da alcun font installato.

I font sono incorporati nel file unico (`src/fonts/`), entrambi con licenza SIL OFL 1.1, il cui testo è accanto ai file:

- **Dela Gothic One**, © 2020 The Dela Gothic Project Authors: titoli, scritte in campo, numeri di maglia, cartelloni.
- **Rubik**, © 2015 The Rubik Project Authors: tutti i testi piccoli.

Le scritte su canvas si disegnano una volta sola, perciò il gioco aspetta i font (`ready` in `src/art.ts`) prima di partire.

I giocatori sono disegnati come un cartone animato (`src/render/toon.ts`): toni netti, pieghe sulle maglie, contorno a
china, volti dipinti in 2D. Le pose vengono tenute circa 0,075 s (`HOLD` in `src/render/figure.ts`), tranne all'inizio
di un gesto e quando il piede tocca la palla.

Una partita dura un pomeriggio: `setSun` in `src/render/light.ts` muove il sole dal calcio d'inizio al fischio finale e
con lui colori, ombre e l'ombra della tribuna, calcolata per ogni pixel senza disegnare la tribuna. Il pubblico segue la palla con la testa, tranne chi chiacchiera col vicino o guarda gli uccelli. Il prato è dipinto
una sola volta all'avvio (`src/render/stadium.ts`). Se il computer non regge, `View.pace` abbassa la risoluzione.

Le altre idee decise ma non ancora realizzate sono in `DA-FARE.md`.

## Meteo

Sole, pioggia con pozze, fango, ghiaccio, neve con pallone arancione. Regole e numeri in `LOGICHE.md`.

- `src/sim/weather.ts`: sorteggio, momento del cambio, mappa del terreno e attrito della palla in ogni punto.
- `src/render/ground.ts`: aspetto del campo sulla stessa mappa, riflessi, impronte, pioggia e neve. Con acqua o ghiaccio
  la scena viene disegnata due volte, la seconda dal basso, per avere riflessi veri. Il ghiaccio con
  le crepe è dipinto una volta sola a inizio partita (`paintIce`).
- Nel fango ci si sporca (`MUDDY` in `view.ts`, `REACH` in `figure.ts`): correndo dal basso in alto, in scivolata
  soprattutto gambe e pantaloncini, da terra tutto il corpo. È solo grafica e le maglie restano riconoscibili.
- `src/render/light.ts`: colori del cielo coperto. In `mockup/` ci sono le immagini da cui si è partiti.

In *Prova squadre* si possono scegliere a mano arbitro e meteo.
