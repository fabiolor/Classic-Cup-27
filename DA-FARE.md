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

Possibile nome del gioco. Prima di usarlo va controllato che sia libero.

### Regole richieste

- Le caratteristiche delle squadre sono tirate a caso a inizio partita, ma bilanciate.
- L'utente può ritirare i dadi al massimo 3 volte.
- Cinque caratteristiche da 0 a 5: attacco, difesa, velocità, teamwork, tecnica.
- 18-20 punti in totale, distribuiti a caso.
- Nei contrasti contano le differenze: pari = 50%, 2 punti = 70%, 3 punti = 80%. Minimo 20%, massimo 80%.

La formula che dà esattamente questi numeri:

    probabilità = limita(50% + 10% × (mio valore − valore avversario), 20%, 80%)

### Cosa cambia ogni caratteristica (proposta)

| Caratteristica | Nel gioco | Contro |
| --- | --- | --- |
| Attacco | precisione e potenza del tiro, tenuta nei contrasti | Difesa |
| Difesa | contrasti vinti, intercetti, riflessi del portiere | Attacco, Tecnica |
| Velocità | corsa, durata dello scatto, recupero del fiato | Velocità |
| Teamwork | precisione dei passaggi, smarcamento dei compagni | nessuno: valore assoluto |
| Tecnica | dribbling, controllo di palla, effetto | Difesa |

I giocatori hanno già parametri individuali (`src/sim/attrs.ts`: `speed`, `hold`, `shot`, `defend`, `burst`, `wind`).
Le caratteristiche di squadra li moltiplicano, così un attaccante resta diverso da un terzino. `burstChance` e
`rideChance` vanno sostituite dalla formula qui sopra. Teamwork e tecnica non hanno ancora un parametro.

### Da decidere

1. **Quanti punti.** Con 18-20 punti su 25 la media è quasi 4 su 5: le squadre si somiglierebbero tutte. Con 15 (media
   3) le differenze si sentono. Proposta: 15.
2. **Stesso totale per tutti.** 18 contro 20 non è bilanciato: il totale va fissato uguale per le due squadre.
3. **Oltre 3 punti di differenza non cambia nulla,** per via dei limiti 20-80%. Un 5 contro uno 0 vale quanto un 5
   contro un 2: i punti in più sono sprecati. O va bene così, o si passa a 6-7% per punto.
4. **Dadi solo nei contrasti veri.** Se un dribbling riuscito bene fallisce per un tiro di dado, sembra un'ingiustizia.
   Il dado decide solo quando i due arrivano insieme sulla palla; chi evita l'avversario passa sempre.
5. **Ritirare: si tiene l'ultimo lancio o si sceglie il migliore?** Proposta: vale l'ultimo, così è una scommessa.
6. **L'avversario si vede prima o dopo i lanci?** Se si vede prima, ritirare diventa una scelta tattica. Proposta: prima.

### Bilanciamento in simulazione

Computer contro computer, a squadre invertite per annullare il vantaggio di campo:

1. Tutte le caratteristiche a 3: verifica che le due squadre vincano in modo uguale.
2. Una caratteristica alla volta da 0 a 5 contro una squadra tutta a 3: misura quanto vale ogni punto in differenza reti.
3. Regola gli effetti finché un punto vale circa lo stesso in ogni caratteristica.
4. Squadre a caso contro squadre a caso: nessuna distribuzione deve vincere più del 55-60% delle volte.
5. Ripeti con il giocatore simulato (principiante ed esperto): il computer sfrutta passaggi e velocità in modo diverso da
   una persona, quindi i soli dati computer contro computer ingannano.

Con circa 3 gol a partita il caso pesa molto: per distinguere il 50% dal 55% servono almeno 800-1000 partite per
confronto. Conviene uno script che le divida su più processi.

## Ordine consigliato

Prima il bilanciamento della Coppa del Caso, poi il meteo: pozze e ghiaccio cambiano il valore di velocità e tecnica, e
sommare due cose non misurate rende impossibile capire quale delle due sbilancia. Gli arbitri sono indipendenti e
possono andare in qualsiasi momento.
