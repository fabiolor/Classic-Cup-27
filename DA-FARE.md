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

## Ordine

Meteo e arbitri diversi vengono dopo la Coppa del Caso. Il meteo cambia il valore di velocità e tecnica: dopo averlo
aggiunto vanno rifatte le misure di bilanciamento.
