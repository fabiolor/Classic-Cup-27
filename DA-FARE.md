# Da fare

Idee decise ma non ancora realizzate.

## 1. Arbitri diversi e meteo

Realizzati: vedi `LOGICHE.md`, punti 8 e 9. Da giudicare giocando: frequenza di ogni meteo (`PLANS`), quantità di pozze
(`WEATHER`), quanto intralcia l'arbitro grasso (`REFS`). La fluidità è a posto anche sul ghiaccio.

**Idea per dopo:** da erba a neve nella stessa partita, con il campo che si imbianca piano piano. La catena completa
(sole, pioggia, poi fango o ghiaccio) è stata scartata: va bene un solo cambio a partita.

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

Realizzati: vedi "Stile grafico" nel `README.md`. Il nome "Coppa del Caso" non risulta usato da altri giochi in una
ricerca sul web, ma questa non è una verifica di marchio: prima di pubblicare va cercato nelle banche dati UIBM ed EUIPO.

## 5. Solo se il gioco va online

Rimandato, per ora si gioca da un solo computer: importazione del registro partite, registrazione delle partite
abbandonate, raccolta delle partite di tutti su un piccolo server.

## Ordine

1. Prova con un joypad vero e giudizi di chi gioca segnati sopra.
2. Da erba a neve.
