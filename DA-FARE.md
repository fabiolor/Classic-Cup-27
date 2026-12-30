# Da fare

Idee decise ma non ancora realizzate.

## 1. Arbitri diversi e meteo

Realizzati: vedi `LOGICHE.md`, punti 8 e 9. Da giudicare giocando: frequenza di ogni meteo (`PLANS`), quantità di pozze
(`WEATHER`), quanto intralcia l'arbitro grasso (`REFS`), fluidità su un computer vero con pioggia e ghiaccio.

## 2. Coppa del Caso

Realizzata: vedi il `README.md`. Resta da controllare che il nome sia libero prima di pubblicare il gioco.

## 3. Audio da rifare

Giudizio di chi gioca: oggi è terribile. Tutti i suoni sono sintetizzati al volo da `src/audio.ts` con toni e fruscii.

### Effetti

- Sostituire i suoni sintetici con registrazioni vere: calcio al pallone (piano, forte, al volo), palo, rete, rimbalzo,
  fischietto, scivolata, parata, uccelli, arbitro che cade.
- Il pubblico è quello che pesa di più: un fondo continuo, più boati, delusione, fischi e cori che seguono l'azione.
- Più varianti per ogni suono, scelte a caso e con altezza leggermente diversa, altrimenti si sente la ripetizione.
- Si possono cercare in rete. Solo licenze che permettono l'uso commerciale senza obblighi (CC0 o simili), con fonte e
  licenza di ogni file annotate nel repo.
- Il gioco è un file unico: i suoni vanno compressi e incorporati. Obiettivo: meno di 2 MB in tutto.

### Telecronaca in lingua inventata

Riferimento: il parlato di Animal Crossing, una lingua strana fatta di suoni brevissimi, ma con l'**intonazione giusta
per quello che succede in campo**. La voce deve essere nostra: niente campioni presi da quel gioco.

- Una sillaba corta dopo l'altra, sintetizzata nel browser: poche vocali e qualche consonante, senza parole vere.
- La frase nasce dall'azione. Ogni evento decide quattro cose: altezza, velocità, volume e curva dell'intonazione.

| Momento | Voce |
| --- | --- |
| Giro palla a centrocampo | bassa, lenta, discorsiva |
| Azione che si avvicina all'area | sale e accelera sempre di più |
| Tiro | uno scatto acuto, poi sospesa |
| Gol | una vocale lunghissima, urlata |
| Palo, parata, tiro fuori | sale e ricade delusa |
| Fallo | indignata |
| Arbitro KO, uccellino colpito | ride |

- I nomi delle squadre o dei giocatori possono avere un suono fisso, così col tempo si riconoscono.
- Deve tacere spesso, e si deve poter spegnere da sola senza togliere gli altri suoni.

Primo passo: una pagina di prova con un pulsante per ogni momento della tabella, da giudicare a orecchio prima di
metterla nel gioco.

## 4. Logo e font

- **Logo** di *Coppa del Caso*, per menu, icona della scheda e cartelloni a bordo campo (oggi c'è ancora "CLASSIC CUP 27").
  Disegno originale. Farlo solo dopo aver controllato che il nome sia libero.
- **Font** più adatto allo stile cartone animato, al posto di Arial Black e Trebuchet, che cambiano da un computer
  all'altro. Serve per titoli, scritte in campo ("GOL!"), numeri delle maglie e cartelloni; per i testi piccoli conta la
  leggibilità. Deve avere le lettere accentate e una licenza che permetta di incorporarlo nel file unico (per esempio
  OFL), annotata nel repo.

## Ordine

Restano l'audio e, indipendenti tra loro, font e logo. Servirà anche il rumore della pioggia, oggi assente.
