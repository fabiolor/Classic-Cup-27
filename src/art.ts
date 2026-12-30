import iconUrl from './art/icon.svg?inline';
import logoUrl from './art/logo.svg?inline';

/** The display face, for canvases. The page has its own rule in index.html. */
export const LETTERS = '"Dela Gothic One", Impact, sans-serif';
export const LOGO = `<img src="${logoUrl}" alt="Coppa del Caso">`;
export const icon = new Image();
const tab = document.createElement('link'); tab.rel = 'icon'; tab.type = 'image/svg+xml'; tab.href = iconUrl; document.head.append(tab); // from here, so the game stays one file
/** Everything painted once on a canvas (shirts, boards, words over heads) has to wait for the lettering. */
export const ready = Promise.race([
  Promise.all([document.fonts.load(`100px ${LETTERS}`, 'A0È'), document.fonts.load('600 16px Rubik'), new Promise((ok) => { icon.onload = icon.onerror = ok; icon.src = iconUrl; })]).catch(() => {}),
  new Promise((ok) => setTimeout(ok, 3000)), // rather plain letters than no game
]);
