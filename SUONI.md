# Suoni

I file stanno in `src/sounds` e finiscono dentro `dist/index.html`. Li genera `scripts/sounds.py`: per cambiarne uno si
modifica lo script, non il file.

```bash
npm pack game-sound-effects && tar xzf game-sound-effects-*.tgz
python3 scripts/sounds.py package/public/sounds            # tutti
python3 scripts/sounds.py package/public/sounds roar-1     # uno solo
```

Servono Python con numpy e scipy, e ffmpeg.

## Provenienza e licenze

Tutte le registrazioni vengono dal pacchetto npm `game-sound-effects`, che le dichiara **CC0 1.0**: uso commerciale libero,
nessun obbligo. Le originali sono di Kenney (kenney.nl), di autori di OpenGameArt e di Freesound. Il pacchetto non riporta
gli autori uno per uno: prima di vendere il gioco conviene controllarli nel suo repository.

| Suoni | Registrazione usata | Raccolta |
| --- | --- | --- |
| Passaggi, tiri, parate, contrasti | `impactPunch`, `impactSoft`, `footstep_grass` | Kenney, Impact Sounds |
| Palo | `impactMetal_heavy` | Kenney, Impact Sounds |
| Applausi, brusio di fondo, battiti di mani | `applause-1`, `crowd-1`, `clap-1..3` | OpenGameArt |
| Pioggia, tuono, pozze, fango | `rain-2`, `thunder-1`, `splash-1,2,4`, `squish-1,3` | OpenGameArt |
| Uccelli, molle, fiatone, fruscio della scivolata | `bird-1,5`, `crow-1`, `spring-1,2`, `breath-1,2`, `leaves-2` | OpenGameArt |
| Uccellino colpito (una delle due versioni) | `duck-1` | Freesound |

Sono costruiti nello script, quindi nostri: voci del pubblico, cori (melodie originali), boati, risate, fischi, fischietto,
rete, ghiaccio, cuore e la parte grave dei colpi al pallone.

## Pubblico

- Due fondi continui: brusio e folla in piedi. Il secondo cresce quando chi ha la palla si avvicina alla porta.
- Boato, delusione, fischi, risate, sussulto e applausi seguono gli eventi.
- Un coro parte ogni 18-40 secondi, se non succede niente, e si interrompe quando l'azione si scalda.
- Durante la mira lo stadio si attutisce e si sente il cuore.

## Telecronaca

La voce è calcolata nel browser (`src/voice.ts`): un ronzio che passa per quattro risonanze, come nella bocca. Nessun campione.
Cosa dire e quando lo decide `src/commentary.ts`.

- **Niente è registrato:** ogni frase viene composta e pronunciata sul momento, quindi può dire qualunque nome.
- **I cognomi sono quelli veri** (`src/names.ts`, con la pronuncia accanto), gli stessi che si leggono a schermo. Il resto è
  una lingua inventata ma coerente: gol, fallo, corner, squadre e numeri hanno sempre la stessa parola.
- Un passaggio viene chiamato mentre parte, col nome di chi lo riceve; più passaggi di fila fanno salire il ritmo.
- **Per non ripetersi:** sette intonazioni, più modi di dire ogni cosa e mai lo stesso due volte di fila, 20 parole di
  riempimento pescate a ogni partita tra più di 50, con tre intercalari preferiti.
- **Umore** (`temper`): si accende se la partita è in bilico negli ultimi 45 secondi, si annoia con quattro gol di scarto.
- Il significato sta in altezza, velocità e volume. Più la palla è vicina alla porta, più sale, accelera e lascia meno pause.
- Una frase più importante interrompe le altre: gol, poi fine partita, risata, fallo e parata, tiro, resto.
- Dopo un tiro e durante la mira tace. Parla circa metà del tempo; quanto, si regola con `TALK.pass` e `TALK.gap`.
- **Prova di comprensione:** un riconoscitore vocale inglese (PocketSphinx), dovendo scegliere tra i 22 cognomi, ne ha
  indovinati 118 su 132; a caso sarebbero 6. I più difficili sono Tibia e Polmoni.
- **Niente scariche:** il soffio delle consonanti resta sotto un quinto della vocale (`HISS` in `voice.ts`) e non parte mai di
  colpo; ogni sillaba ha la stessa forza. In "Prova suoni" si può scegliere la voce a sole vocali.
- Tasto N, o il pulsante nel menu, spegne solo la telecronaca. M spegne tutto. La scelta viene ricordata.
