import { DEFAULT_LP } from './game.js';

const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
const DIVISIONS = { IV: 0, III: 1, II: 2, I: 3 };

/** Convertit une entrée league-v4 en total de LP comparable d'un rang à l'autre. */
export function toSnapshot(entry) {
  if (!entry) return null;
  const tier = TIERS.indexOf(entry.tier);
  // Master, Grandmaster et Challenger partagent la même échelle de LP.
  const total = tier === -1
    ? TIERS.length * 400 + entry.leaguePoints
    : tier * 400 + DIVISIONS[entry.rank] * 100 + entry.leaguePoints;
  const label = tier === -1
    ? `${entry.tier} ${entry.leaguePoints} LP`
    : `${entry.tier} ${entry.rank} ${entry.leaguePoints} LP`;
  return { total, games: entry.wins + entry.losses, label };
}

/** Vrai quand league-v4 a intégré la partie (le classement peut avoir un peu de retard). */
export function isUpdated(before, after) {
  if (!after) return true; // non classé (placements) : rien à attendre
  if (!before) return true;
  return after.games > before.games;
}

/** LP gagnés sur UNE partie, et nouveau point de référence. */
export function settle(before, after, won) {
  if (!before || !after) return { lp: won ? DEFAULT_LP : 0, estimated: won, next: after ?? before };
  const played = after.games - before.games;
  const delta = after.total - before.total;
  const exact = played === 1 && (!won || (delta > 0 && delta <= 100));
  // Plusieurs parties d'un coup : on n'en consomme qu'une, les suivantes seront estimées.
  const next = played > 1 ? { ...after, games: before.games + 1 } : after;
  if (!won) return { lp: 0, estimated: false, next };
  return { lp: exact ? delta : DEFAULT_LP, estimated: !exact, next };
}
