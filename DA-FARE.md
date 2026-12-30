# Da fare

Idee decise ma non ancora realizzate.

## 1. Arbitri diversi e meteo

Realizzati: vedi `LOGICHE.md`, punti 8 e 9. Da giudicare giocando: frequenza di ogni meteo (`PLANS`), quantità di pozze
(`WEATHER`), quanto intralcia l'arbitro grasso (`REFS`), fluidità su un computer vero con pioggia e ghiaccio.

## 2. Coppa del Caso

Realizzata: vedi il `README.md`. Resta da controllare che il nome sia libero prima di pubblicare il gioco.

## 3. Audio

Rifatto: vedi `SUONI.md`. Da giudicare a orecchio con "Prova suoni" nel menu, un pulsante per suono:

- **Pubblico:** è costruito con voci sintetiche, perché non si sono trovate registrazioni di stadio con licenza libera (CC0)
  tra le fonti raggiungibili. Se non convince, basta scaricarne una da freesound.org con filtro "Creative Commons 0" e
  sostituire il file.
- **Telecronaca:** quanto parla (`TALK.gap`), quanto è acuta, se i nomi si riconoscono.
- **Volumi:** tutti in `MIX`, in `src/audio.ts`.

## 4. Logo e font

- **Logo** di *Coppa del Caso*, per menu, icona della scheda e cartelloni a bordo campo (oggi c'è ancora "CLASSIC CUP 27").
  Disegno originale. Farlo solo dopo aver controllato che il nome sia libero.
- **Font** più adatto allo stile cartone animato, al posto di Arial Black e Trebuchet, che cambiano da un computer
  all'altro. Serve per titoli, scritte in campo ("GOL!"), numeri delle maglie e cartelloni; per i testi piccoli conta la
  leggibilità. Deve avere le lettere accentate e una licenza che permetta di incorporarlo nel file unico (per esempio
  OFL), annotata nel repo.

## Ordine

Restano, indipendenti tra loro, font e logo.
