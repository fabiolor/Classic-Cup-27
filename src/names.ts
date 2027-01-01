import { TEAM } from './sim/constants';

/**
 * Who plays, in the order of SQUAD: keeper, four backs, wing, two midfielders, wing, two strikers. All invented: the surname
 * hints at the job, like those of the referees. `say` is how the commentator reads it: capitals are sounds Italian writes
 * with two letters (C ciao, G gelo, S scia, L aglio, N gnomo, Z pizza), x is the Spanish j, the accent marks the stress.
 */
export interface Name { first: string; last: string; say: string }
const list = (t: string): Name[] => t.trim().split('\n').map((r) => { const [first, last, say] = r.trim().split(/\s+/); return { first, last, say }; });

export const NAMES: [Name[], Name[]] = [list(`
  Nando   Manolarga  manolàrga
  Rocco   Tibia      tìbia
  Ivo     Muraglia   muràLLa
  Osvaldo Catenaccio katenàCCo
  Duilio  Stinco     stìnko
  Lello   Fascia     fàSSa
  Ugo     Polmoni    polmòni
  Dante   Geometri   Geòmetri
  Pino    Volata     volàta
  Sandro  Puntazza   puntàZZa
  Ciro    Traversa   travèrsa`), list(`
  Paco    Guantes    gwàntes
  Curro   Muletas    mulètas
  Chema   Zarpazo    sarpàso
  Nacho   Candado    kandàdo
  Fermín  Tobillo    tobìLo
  Pepe    Centella   sentèLa
  Tito    Brújula    brùxula
  Lalo    Compás     kompàs
  Kiko    Regate     regàte
  Rulo    Trallazo   traLàso
  Moncho  Chilena    Cilèna`)];
export const nameOf = (id: number) => NAMES[id < TEAM ? 0 : 1][id % TEAM];
