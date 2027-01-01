# Logiche di gioco

Come funziona la partita, regola per regola. Descrive quello che il codice fa oggi; le idee future sono in `DA-FARE.md`.
Se cambi una regola, aggiorna anche questo file. I numeri citati stanno nei file indicati tra parentesi.

## 1. La partita

- 11 contro 11, 4-4-2, due tempi da 120 secondi. Campo compatto, 82 × 54 metri (`constants.ts`).
- Si attacca sempre nella stessa direzione: la squadra 0 verso destra, anche nel secondo tempo.
- A tempo scaduto l'azione pericolosa può finire: fino a 8 secondi in più se si sta mirando, tirando o si è vicini
  all'area.
- Mentre si prende la mira il tempo rallenta e il cronometro quasi si ferma.
- Riprese veloci: rimessa laterale con i piedi, rinvio dal fondo, corner, punizione, rigore. Non c'è il fuorigioco.
- Al calcio d'inizio ognuno resta nella propria metà campo e gli avversari fuori dal cerchio.

## 2. La palla

Corpo libero con gravità, resistenza dell'aria, effetto Magnus, rimbalzo e attrito (`ball.ts`). Non è mai incollata al
piede: condurla è una serie di tocchi, e tra un tocco e l'altro chiunque può prenderla.

## 3. I comandi e cosa decidono

- **Passaggio.** Va al compagno nella direzione scelta. In avanti la palla è mandata dove lui *sarà*, sulla corsa verso
  la sua zona; indietro va sui piedi (`passing.ts`). Se in quella direzione non c'è nessuno, va nello spazio.
- **Cross e lancio.** Stesso tasto tenuto premuto più di 0,17 secondi. Il lancio (`LOB`, `planLob`) cade nello spazio
  entro 8 metri dal compagno dove lui arriva in tempo e l'avversario più vicino no; il punto conta ad altezza petto, dove
  la palla si prende davvero. In area invece la palla viene alzata sul compagno.
- **Tiro.** Tocco: tiro rapido. Tenuto: mira da dietro, al massimo 1,5 secondi. Più si aspetta, più è preciso. Si può
  mirare da 25 metri fino a 9,5 dalla linea di fondo, cioè a metà tra il limite dell'area grande e quello della piccola
  (`AIM.range`, `AIM.near`). Quando si può, sulla testa del giocatore compare "PRENDI LA MIRA".
- **Il computer che prende la mira** (`DUEL`). Solo contro una persona, che in quel momento comanda il portiere: vedi 5 bis.
- **Al volo e di testa.** Tiro o passaggio premuti mentre la palla arriva.
- **Dribbling.** Avanti = tacco sopra la testa, di lato = sterzata, indietro = suola, da fermo = doppio passo. Ingannano
  solo i difensori vicini e di fronte.
- **Contrasto in piedi** e **scivolata**: vedi il punto 5.
- **Intercetto.** Il giocatore controllato ha una gamba più lunga degli altri e la corsa si aggiusta da sola se sta per
  incrociare la palla.

## 4. Scatto e fiato

- Uno scatto dura circa 0,4 secondi e la direzione è bloccata.
- Con la palla è un piccolo passaggio in avanti a sé stessi: chi incrocia la traiettoria la prende.
- Dopo uno scatto il fiato è corto per circa 4,5 secondi. Un secondo scatto si può fare subito, ma poi il giocatore resta
  piegato e lento per circa 2,8 secondi.

## 5. Chi vince il duello

Tutte le probabilità stanno tra il **20%** e l'**80%** (`duel` in `sheet.ts`).

| Situazione | Probabilità che chi ha la palla la tenga |
| --- | --- |
| Contrasto in piedi arrivato sulla palla | 50% + 10% × (mio Attacco − sua Difesa) |
| Difensore solo sulla strada, senza contrasto, con la palla lontana dal piede | 65% + 10% × (mia Tecnica − sua Difesa) |
| Scivolata arrivata sulla palla | 0%: la palla è sempre persa e chi la perde inciampa |
| Scivolata che prende il giocatore e non la palla | fallo, rigore se in area |

- Dopo una **scivolata riuscita** chi ha perso la palla resta a terra circa un secondo (`SLIDE.trip`), la palla si
  allontana piano e chi ha scivolato si rialza prima. La riprende chi ha scivolato nel 71% dei casi, un compagno nel 21%,
  l'avversario derubato nell'1% (prima: 2%, 31% e 44%). Vale anche a parti invertite.
- Il ruolo sposta il risultato di pochi punti: un attaccante tiene meglio palla, un terzino la ruba meglio (`attrs.ts`).
- Il difensore superato resta sbilanciato per circa 0,4 secondi.
- Se la palla è stata allungata con uno scatto, un contrasto che la raggiunge la porta sempre via.
- Il dado si tira solo se il difensore arriva davvero sulla palla: chi lo evita passa sempre.
- Una finta riesce più spesso se Tecnica supera la Difesa di chi la subisce: circa 16% in più, in proporzione, per punto.

## 5 bis. Il portiere

- **Retropassaggio.** Se un compagno gliela passa di piede, il portiere non può usare le mani finché non la tocca qualcun
  altro: la gioca con i piedi e lo comanda chi gioca. Se perde palla, la porta è vuota. Di testa si può.
- **Duello sul tiro mirato del computer** (`DUEL`). Quando il computer tirerebbe da dove si può mirare e ha un metro di
  spazio, il 60% delle volte prende la mira; tra una e l'altra passano almeno 12 secondi di gioco. Circa 3 a partita.
  - Il mirino si vede ma fino al 60% del tempo può essere una finta. La traiettoria non si vede.
  - Sinistra e destra spostano il portiere, K lo tuffa verso la direzione tenuta. Altezza e distanza le regola lui.
  - Chi si tuffa prima del tiro viene spiazzato.
  - Il rallentatore continua, più leggero, durante il volo della palla (`flight` in `LEVELS`).
  - Finito il tiro il portiere torna al computer. In ogni altra situazione resta automatico.
- Gol subiti nei duelli da un portiere simulato che si tuffa dalla parte giusta (600 duelli per riga):

| Riflessi | Facile | Normale | Difficile |
| --- | --- | --- | --- |
| 0,3 secondi | 15% | 15% | 21% |
| 0,5 secondi | 22% | 29% | 48% |
| Non fa niente | 87% | 89% | 94% |

## 6. Coppa del Caso: le squadre

- 15 punti a squadra, da 0 a 5 per caratteristica. Tutte le combinazioni sono ugualmente probabili.
- L'avversario si vede prima. I propri dadi si ritirano al massimo tre volte e vale sempre l'ultimo lancio.
- Una squadra con tutti 3 gioca con i valori di base dei suoi giocatori.

| Caratteristica | Su cosa agisce |
| --- | --- |
| **Attacco** | tenere palla nel contrasto; precisione e potenza del tiro; quanto spesso gli attaccanti si inseriscono |
| **Difesa** | vincere i contrasti; non abboccare alle finte; velocità del tuffo del portiere |
| **Velocità** | corsa; durata dello scatto; recupero del fiato |
| **Teamwork** | errore nei passaggi rasoterra (solo sotto il 3: da 3 in su vanno dove devono); prontezza dei compagni a smarcarsi e a coprire |
| **Tecnica** | riuscita delle finte; superare chi è solo sulla strada; corsa con la palla; controllo e tocchi più corti |

Pesi (`WORTH` in `sheet.ts`, per ogni punto di distanza dal 3, prima della correzione qui sotto):

| Peso | Valore | Significato |
| --- | --- | --- |
| `shot` | 8,5% | precisione del tiro, e in parte potenza |
| `runs` | +4% | probabilità di un inserimento |
| `dive` | 4,5% | velocità del tuffo |
| `speed`, `burst`, `wind` | 1,5%, 6%, 8% | corsa, durata dello scatto, fiato |
| `stray` | 0,035 rad | errore di direzione dei passaggi |
| `react` | 8,5% | tempo di reazione dei compagni |
| `feint`, `carry`, `touch` | 16%, 2,8%, 12% | finte, corsa con la palla, controllo |

**Perché sopra e sotto il 3 non pesano uguale.** Migliorare ciò che va già bene rende meno di quanto costi peggiorarlo.
Senza correzione le squadre sbilanciate perdevano più spesso di quelle equilibrate. `GAIN` e `LOSS` alzano il valore dei
punti sopra il 3 e abbassano quello dei punti sotto. I duelli del punto 5 usano sempre i punti veri, senza correzione.

## 7. I compagni e il computer

- In attacco ogni giocatore avanza verso la sua zona e cerca una linea di passaggio libera (`ai.ts`).
- In difesa uno va sulla palla, uno copre, gli altri marcano a zona stringendo vicino alla porta.
- Quando la palla è del giocatore umano, il computer gli lascia un attimo di respiro prima di contrastarlo.
- **Chi resta fermo con la palla viene attaccato.** Dopo 0,8 secondi nello stesso raggio di 2 metri gli avversari si
  avvicinano e contrastano sempre più spesso, fino al massimo dopo 2 secondi (`DAWDLE` in `constants.ts`, `rob` in
  `LEVELS`). A Normale la palla si perde di solito in circa 3 secondi. Chi corre non è toccato da questa regola.
- Il livello di difficoltà cambia solo il computer: riflessi, corsa, errori di tiro e passaggio, aggressività, portiere
  (`LEVELS` in `types.ts`). Si somma alle caratteristiche della squadra.
- **Il computer non adatta il gioco alle proprie caratteristiche:** con 0 in Attacco gioca come con 5.

## 8. Arbitro e uccellini

- **Arbitro** (`referee.ts`). Non va mai verso la palla: se gli arriva vicino indietreggia. La palla gli rimbalza addosso.
  Colpo forte alle spalle: KO per 5 secondi. Scivolata: rotola dal dolore. Il gioco non si ferma. Anche da KO i falli
  vengono fischiati.
- **Tre arbitri** (`REFS`), uno a partita, estratto con uguale probabilità e annunciato al calcio d'inizio:

| | Normale | Superallenato | Grasso |
| --- | --- | --- | --- |
| Corsa massima | 8,4 m/s | 10,2 m/s: più di un giocatore senza scatto (7,3) | 5,2 m/s |
| Dove sta | dietro l'azione, di lato | come il normale, più preciso | in mezzo al campo, davanti alla palla |
| Schiva i palloni che vede arrivare | metà delle volte | quasi sempre | mai |
| Corpo | come un giocatore | come un giocatore | quasi il doppio |
| Fiato | non si stanca | non si stanca | ogni 4,5 secondi di corsa si piega per 2,2 |
| Chi gli corre addosso | lo atterra | lo atterra | gli rimbalza sulla pancia e perde la corsa |
| Contatti a partita (240 partite) | 0,9 | 0,7 | 5,7 |

  La media gol non cambia in modo rilevante: 3,8, 3,6 e 3,5 (±0,12).
- **Stormo** (`birds.ts`). Dieci uccelli ogni 30-46 secondi. Solo una palla sopra i 2,4 metri può colpirne uno, al massimo
  uno per tiro: la palla rallenta e devia. Volano solo quando non piove e non nevica, e mai nelle partite
  che gelano: il ghiaccio basta e avanza.

## 9. Meteo

Il meteo agisce sulla palla e mai sulla corsa: i giocatori hanno i tacchetti (`weather.ts`). Unica eccezione la scivolata. C'è al massimo un cambio a
partita, tra il 25% e il 60% del tempo, annunciato. Il cielo cambia in 5 secondi, il terreno in 20.

| Partita | Frequenza (`PLANS`) |
| --- | --- |
| Sole | 40% |
| Sole, poi pioggia | 15% |
| Pioggia | 5% |
| Pioggia, poi fango | 15% |
| Pioggia, poi ghiaccio | 10% |
| Neve, con pallone arancione | 15% |

| Terreno (`GROUNDS`) | Quanto copre | Palla che rotola | Rimbalzo |
| --- | --- | --- | --- |
| Erba asciutta | | rallenta di 0,95 m/s al secondo | normale |
| Erba bagnata | tutto, con la pioggia | 0,7: più veloce | poco più basso |
| Pozza | 10% | **si ferma** in un paio di metri | quasi nullo |
| Fango | 40%, di più a centrocampo e davanti alle porte | 3,4 | basso |
| Neve | tutto | 3,6: **si ferma** presto | basso |
| Ghiaccio | 60% | **la frena solo l'aria** | normale |

- La mappa di pozze, fango e ghiaccio è diversa in ogni partita ed è la stessa per fisica e grafica: la palla si ferma
  dove si vede l'acqua. Il dischetto di centrocampo resta asciutto.
- **Scivolata sul ghiaccio** (`SLIDE`): dura fino alla fine della lastra, perdendo pochissima velocità, o fino al bordo del
  campo. Per tutto il tragitto può prendere la palla, fare fallo e falciare l'arbitro. Finché scivola non si
  comanda, ma con H si passa a un compagno.
- **Scivolata nel fango:** va circa una volta e mezza più lontano che sull'erba.
- **Idea di fondo:** ogni terreno chiede un gioco diverso. Pioggia: palla alta sopra le pozze. Ghiaccio: niente scivolate.
  Fango: palla a metà tra erba e acqua, scivolate più lunghe.
- **Alto o basso.** Passaggi riusciti tra 14 e 28 metri, scelti a caso alti o bassi, computer contro
  computer (±2 punti, ±4 con la pozza in mezzo):

| | Basso | Alto |
| --- | --- | --- |
| Sole | 69% | 64% |
| Pioggia, strada libera | 67% | 59% |
| Pioggia, pozza sulla strada | 47% | 52% |
| Fango | 71% | 64% |
| Ghiaccio | 69% | 58% |
| Neve | 76% | 61% |

  Un principiante simulato che lancia sempre perde di 1,6 gol col sole, contro 1,0 se passa basso (±0,12, 200 partite).
  Con la pioggia le due scelte si equivalgono: 1,8 e 2,0. Le misure del punto 10 sono precedenti a questo lancio.

- Chi passa conosce il terreno: sulla neve e nel fango il passaggio rasoterra parte più forte. Una pozza sulla strada
  vale come un avversario: il computer la evita e l'anello del compagno diventa arancione. Il lancio la scavalca.
- Gol a partita, computer contro computer, 200 partite per tipo (±0,12): sole 3,8; sole e pioggia 3,4; pioggia 3,3;
  fango 3,8; ghiaccio 3,6; neve 3,5. Con la pioggia riesce il 66% dei passaggi invece del 74%.

## 10. Bilanciare con un essere umano

Conta solo questo: il computer contro il computer serve a trovare gli errori grossi, non a decidere.

1. **Prova rapida.** `npm run balance -- 1200 human` fa giocare un principiante simulato contro il computer e dice quanti
   gol di differenza vale ogni punto, in mano al giocatore e in mano al computer. Obiettivo: valori simili tra loro.
2. **Limite della prova.** Il principiante simulato non mira, usa poco le finte e scatta a caso. Quindi **sottovaluta
   Tecnica e Velocità**, che in mano a una persona possono valere di più.
3. **Prova vera.** Dal menu, *Prova squadre* imposta a mano le caratteristiche delle due squadre. Con O (Select sul
   gamepad) si cambiano anche a partita in corso, con effetto immediato: quelle partite restano nel registro ma non
   entrano nelle medie. *Registro partite* conserva nel browser ogni partita finita e *Copia i dati* le dà in formato
   CSV. Chi cambia i pesi deve alzare `RULES` in `sheet.ts`, per non mescolare partite giocate con regole diverse.
4. **Quanto fidarsi.** Il risultato di una singola partita oscilla di circa 1,7 gol per puro caso. Dieci partite non
   dimostrano nulla sul risultato. Servono invece a sentire se una caratteristica *si nota*: gioca con 5 e con 0 nella
   stessa voce e guarda se cambia qualcosa.

### Ultime misure

Regole versione 2 (con meteo e arbitri sorteggiati), livello Normale, 1200 partite, principiante simulato contro computer. Gol di differenza a partita per
ogni punto, errore standard 0,03:

| Caratteristica | In mano al giocatore | In mano al computer |
| --- | --- | --- |
| Attacco | 0,00 | +0,21 |
| Difesa | +0,13 | +0,09 |
| Velocità | +0,04 | +0,12 |
| Teamwork | +0,05 | +0,25 |
| Tecnica | +0,12 | +0,01 |

Le differenze rispetto alla versione 1, senza meteo, rientrano nel caso: il meteo non cambia il valore delle
caratteristiche.

**Non è ancora bilanciato:** Attacco, Velocità e Teamwork danno poco o niente al principiante simulato, mentre Teamwork e Attacco
sono le armi migliori del computer. Prima di toccare i pesi va controllato con una persona vera, perché il principiante
simulato non sfrutta né gli spazi né la corsa.

Il meteo cambia invece la difficoltà. Principiante simulato contro computer, Normale, 240 partite per riga:

| | Gol fatti | Gol subiti |
| --- | --- | --- |
| Sole | 0,94 | 2,11 |
| Neve | 0,88 | 2,21 |
| Pioggia, poi fango | 0,90 | 2,40 |
| Sole, poi pioggia | 0,81 | 2,36 |
| Pioggia, poi ghiaccio | 0,63 | 2,69 |
| Pioggia tutta la partita | 0,57 | 2,59 |
| Arbitro grasso, col sole | 0,95 | 1,96 |
| Arbitro superallenato, col sole | 0,91 | 2,12 |

Il computer evita le pozze, il principiante simulato no: da verificare con una persona prima di correggere.

Computer contro computer, 1200 partite sorteggiate, prima del meteo: le squadre sbilanciate vincono il 41% e perdono il 39% contro quelle
equilibrate. Gol a partita: 3,6.
