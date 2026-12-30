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

- La lingua è inventata ma sempre uguale: ogni giocatore e squadra ha il suo nome, e gol, fallo e corner la loro parola.
- Il significato sta in altezza, velocità e volume. Più la palla è vicina alla porta, più sale, accelera e lascia meno pause.
- Una frase più importante interrompe le altre: gol, poi fine partita, risata, fallo e parata, tiro, resto.
- Dopo un tiro e durante la mira tace. Parla tra il 12% e il 50% del tempo (verificato dai test).
- Tasto N, o il pulsante nel menu, spegne solo la telecronaca. M spegne tutto. La scelta viene ricordata.
