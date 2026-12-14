// Qui voit quoi : chaque joueur d'une run n'agit que sur sa propre place.
import { accountsOf, currentStageIndex, directCost, isShopping, regionCost } from './game.js';

/** Place de l'utilisateur dans la run (par l'un de ses comptes Riot), ou -1. */
export function seatOf(run, user) {
  const mine = new Set(user?.riots?.map((r) => r.puuid));
  // La place inscrite à son nom passe avant celle où il n'apparaît qu'en compte secondaire.
  const main = run.players.findIndex((p) => mine.has(p.puuid));
  return main !== -1 ? main : run.players.findIndex((p) => (p.alts ?? []).some((a) => !a.until && mine.has(a.puuid)));
}

// Les runs créées avant les comptes n'ont pas de créateur : tous leurs joueurs peuvent les gérer.
export const canManage = (run, user) => seatOf(run, user) !== -1 && (!run.ownerId || run.ownerId === user.id);

/** Version de la run envoyée à un joueur : bourse, roulette et lootbox des autres sont masquées. */
export function viewFor(run, user, isRegistered, sync = null) {
  const seat = seatOf(run, user);
  const { processed, players, ownerId, ...rest } = run;
  return {
    ...rest,
    stageIndex: currentStageIndex(run),
    shopping: isShopping(run),
    directCost: directCost(run),
    regionCost: regionCost(run),
    you: seat,
    canManage: canManage(run, user),
    players: players.map(({ puuid, alts, offer, boxOffer, boxRegion, freeBoxes, wallet, ...p }, i) => ({
      ...p,
      registered: accountsOf(players[i]).some((a) => !a.until && isRegistered(a.puuid)),
      // Les identifiants Riot internes ne sortent pas du serveur.
      accounts: accountsOf(players[i]).filter((a) => !a.until).map(({ riotId }) => ({ riotId })),
      ...(i === seat ? { offer, boxOffer, boxRegion, freeBoxes, wallet } : {}),
    })),
    sync,
  };
}
