# Mockup dello stile finale

Immagini statiche rese con il motore del gioco, non ancora parte del gioco. `mock.ts` compone la scena (prato, stadio,
meteo, uccellini, barella), `glsl.ts` contiene rumore e ombra dello stadio, `render/` le versioni modificate di
`toon.ts` e `figure.ts`.

Per rigenerarle: copiare `src/` del gioco in questa cartella, sovrascrivere `src/render/` con i file di `render/`, poi
`npx esbuild mock.ts --bundle --outfile=m.js` e `S=2 bash set.sh`.
