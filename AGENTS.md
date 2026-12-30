# Istruzioni per gli agenti

Gioco di calcio arcade per browser: vero 3D, partite da circa 5 minuti, stile cartone animato giapponese caricaturale.
TypeScript, Three.js, Vite. Nessun server: `npm run build` produce un solo file, `dist/index.html`.

## Dove leggere

- `README.md`: comandi, struttura, stile grafico.
- `LOGICHE.md`: tutte le regole di gioco e i pesi del bilanciamento. **Va aggiornato insieme al codice.**
- `SUONI.md`: suoni, telecronaca, provenienza e licenze. Ogni file nuovo va annotato lì; solo CC0 o fatto da noi.
- `DA-FARE.md`: idee decise e non ancora realizzate, con l'ordine.

## Comandi

```bash
npm install
npm run dev                      # gioco in locale
npm test                         # test
npm run build                    # controllo dei tipi e build
npm run simulate -- 40 1         # partite computer contro computer, statistiche medie
npm run balance -- 1200 human    # quanto vale ogni caratteristica in mano a un giocatore simulato
```

Prima di consegnare devono passare `npm test` e `npm run build`.

## Regole del codice

- `src/sim` non usa DOM, Three.js, `Math.random` né l'orologio. Passo fisso a 120 Hz, tutto riproducibile dal seme.
- Uccelli, arbitro e meteo hanno un generatore casuale proprio, per non alterare quello della partita (`m.rand`).
- La simulazione comunica con grafica e suoni solo tramite `match.events` e il suo stato. La grafica non la modifica mai.
- Assi: `x` lunghezza (la squadra 0 attacca verso +x), `z` larghezza (+z verso la telecamera), `y` altezza. Metri e secondi.
- I valori da tarare stanno in costanti con nome (`constants.ts`, `sheet.ts`, `REF`, `FLOCK`, `LEVELS`), non sparsi.
- Codice, commenti e commit in inglese. Testi del gioco e documenti in italiano.

## Regole di progetto

- **Il bilanciamento si giudica con un essere umano ai comandi.** Le simulazioni trovano gli errori, non decidono. Non
  cambiare la difficoltà se non è stato chiesto.
- Un effetto casuale si dichiara solo con abbastanza partite: con meno di 200 per variante le differenze sono rumore.
- La grafica si controlla guardando immagini del gioco vero, non solo i test.
- I controlli stanno su quattro tasti in fila (H J K L), a coppie attacco/difesa. Non aggiungerne altri.
- Personaggi, nomi, marchi e sponsor sono originali: niente di SNK, FIFA, Inazuma Eleven o giocatori reali.
- Il meteo agisce sulla palla, non sulla corsa dei giocatori. Unica eccezione: la scivolata, più lunga nel fango e senza fine sul ghiaccio.
