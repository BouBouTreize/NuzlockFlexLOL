// Qui voit quoi : chaque joueur d'une run n'agit que sur sa propre place.
import { currentStageIndex, directCost, regionCost } from './game.js';

/** Place de l'utilisateur dans la run (par son compte Riot vérifié), ou -1. */
export const seatOf = (run, user) => (user?.riot ? run.players.findIndex((p) => p.puuid === user.riot.puuid) : -1);

// Les runs créées avant les comptes n'ont pas de créateur : tous leurs joueurs peuvent les gérer.
export const canManage = (run, user) => seatOf(run, user) !== -1 && (!run.ownerId || run.ownerId === user.id);

/** Version de la run envoyée à un joueur : bourse, roulette et lootbox des autres sont masquées. */
export function viewFor(run, user, isRegistered, sync = null) {
  const seat = seatOf(run, user);
  const { processed, players, ownerId, ...rest } = run;
  return {
    ...rest,
    stageIndex: currentStageIndex(run),
    directCost: directCost(run),
    regionCost: regionCost(run),
    you: seat,
    canManage: canManage(run, user),
    players: players.map(({ puuid, offer, boxOffer, boxRegion, freeBoxes, wallet, ...p }, i) => ({
      ...p,
      registered: isRegistered(puuid),
      ...(i === seat ? { offer, boxOffer, boxRegion, freeBoxes, wallet } : {}),
    })),
    sync,
  };
}
