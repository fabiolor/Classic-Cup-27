# Da fare

Idee decise ma non ancora realizzate. Il meteo è descritto nel `README.md`.

## 1. Arbitri diversi

Uno a partita, estratto a caso e annunciato all'inizio.

| Tipo | Corsa | Comportamento | Quanto intralcia |
| --- | --- | --- | --- |
| Normale | come oggi | come oggi | come oggi, circa 2,5 contatti a partita |
| Superallenato | più veloce dei giocatori, scatta spesso | sempre addosso all'azione, schiva quasi tutto | poco: arriva ovunque ma si toglie |
| Grasso | lento, sempre stanco | ansima, si piega sulle ginocchia, non schiva | molto di più |

Dove intervenire: i valori di `REF` in `src/sim/referee.ts` diventano un profilo per tipo. Servono anche larghezza del
corpo e probabilità di schivare, oggi fisse. Per la stanchezza esistono già le pose dei giocatori (`tired`, `spent`).

**Problema da risolvere:** un arbitro lento resta lontano dalla palla, quindi intralcerebbe *meno*. Perché intralci di
più deve restare in mezzo al campo, dove passa il gioco, essere più largo e non spostarsi.

Fatto quando: in simulazione il grasso ha almeno il doppio dei contatti del normale, il superallenato meno del normale,
e nessuno dei tre cambia la media gol di più del 10%.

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

## Ordine

Meteo e arbitri diversi vengono dopo la Coppa del Caso. Il meteo cambia il valore di velocità e tecnica: dopo averlo
aggiunto vanno rifatte le misure di bilanciamento. L'audio è indipendente
e può andare in qualsiasi momento.
