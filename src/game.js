// Règles du jeu : aucune entrée/sortie ici, uniquement l'état d'une run.
import { randomInt, randomUUID } from 'node:crypto';

export const TEAM_SIZE = 5;
/** Joueurs possibles selon la file : l'équipe en Flex, seul ou à deux en classée solo/duo et en draft normale. */
export const QUEUE_SIZES = { flex: [TEAM_SIZE], ranked: [1, 2], draft: [1, 2] };
export const STARTERS = 3;
/** Nombre de champions à désigner pour le tirage « sur liste ». */
export const WISH_SIZE = 3;
export const ROULETTE_SIZE = 5;
export const BOX_SIZE = 3;
export const DIRECT_FACTOR = 2.5;
export const REGION_FACTOR = 1.5;
/** PokéDollars gagnés par chaque joueur à chaque victoire : un montant fixe, sans rapport avec le classement Riot. */
export const WIN_POINTS = 20;
/** Prix d'une lootbox, le même pour toutes les runs. */
export const BOX_COST = 20;
// Bonus de performance : multiplicateurs appliqués aux PokéDollars d'une victoire.
export const BEST_FACTOR = 1.5;
export const WORST_FACTOR = 0.75;
export const DEFEAT_BEST_FACTOR = 0.5;
/** Postes au sens de match-v5 (teamPosition). */
export const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];

// Chaque région garde son badge. À chaque run, le tirage décide lesquelles sont des arènes et lesquelles
// forment le Conseil des 4.
const TERRITORIES = [
  { region: 'demacia', arena: 'Arène de Demacia', council: 'Demacia', badge: 'Badge Égide' },
  { region: 'bilgewater', arena: 'Arène de Bilgewater', council: 'Bilgewater', badge: 'Badge Marée' },
  { region: 'piltover', arena: 'Arène de Piltover', council: 'Piltover', badge: 'Badge Rouage' },
  { region: 'ionia', arena: 'Arène d’Ionia', council: 'Ionia', badge: 'Badge Lotus' },
  { region: 'zaun', arena: 'Arène de Zaun', council: 'Zaun', badge: 'Badge Alambic' },
  { region: 'mount-targon', arena: 'Arène de Targon', council: 'Targon', badge: 'Badge Astral' },
  { region: 'freljord', arena: 'Arène de Freljord', council: 'Freljord', badge: 'Badge Givre' },
  { region: 'noxus', arena: 'Arène de Noxus', council: 'Noxus', badge: 'Badge Conquête' },
  { region: 'shurima', arena: 'Arène de Shurima', council: 'Shurima', badge: 'Badge Soleil' },
  { region: 'shadow-isles', arena: 'Arène des Îles Obscures', council: 'Les Îles Obscures', badge: 'Badge Brume' },
  { region: 'ixtal', arena: 'Arène d’Ixtal', council: 'Ixtal', badge: 'Badge Liane' },
  { region: 'void', arena: 'Arène du Néant', council: 'Le Néant', badge: 'Badge Abîme' },
];

const ARENA_COUNT = 8;

/** Régions (au sens de l'univers LoL) qui peuvent accueillir une arène ou un membre du Conseil. */
export const ARENA_REGIONS = TERRITORIES.map((t) => t.region);

export class GameError extends Error {}

export function buildStages(winsPerArena, rng = randomInt) {
  const order = draw(TERRITORIES, TERRITORIES.length, rng);
  return [
    ...order.slice(0, ARENA_COUNT).map((t) => ({ region: t.region, name: t.arena, badge: t.badge, wins: winsPerArena, type: 'arena' })),
    ...order.slice(ARENA_COUNT).map((t) => ({ region: t.region, name: `Conseil des 4 : ${t.council}`, badge: null, wins: 1, type: 'league' })),
    { name: 'Maître de la Ligue', badge: null, wins: 1, type: 'league' },
  ];
}

export function createRun({ name, region, players, winsPerArena = 1, mode = 'easy', bonus = false, queue = 'flex' }, now = Date.now()) {
  const sizes = QUEUE_SIZES[queue];
  if (!sizes) throw new GameError('Type de run inconnu.');
  if (!sizes.includes(players.length)) {
    throw new GameError(queue === 'flex' ? 'Il faut exactement 5 comptes Riot.' : 'Une run solo ou duo se joue à un ou deux.');
  }
  if (new Set(players.map((p) => p.puuid)).size !== players.length) {
    throw new GameError('Le même compte est présent plusieurs fois.');
  }
  return {
    id: randomUUID(),
    name,
    region,
    createdAt: now,
    activeAt: null,
    endedAt: null,
    status: 'draft',
    // 'role' : facile (champions du rôle choisi), 'easy' : normal, 'hard' : difficile.
    settings: { winsPerArena, boxCost: BOX_COST, mode, bonus, queue },
    roles: null, // mode difficile : { list: un poste par joueur, at: date du tirage }
    stages: buildStages(winsPerArena),
    leagueAt: null, // le Conseil des 4 commence quand chacun a confirmé ses derniers achats
    wins: 0,
    losses: 0,
    players: players.map((p) => ({
      puuid: p.puuid,
      riotId: p.riotId,
      role: null, // mode facile : le poste choisi par le joueur
      wallet: 0,
      champions: [],
      offer: null,
      boxOffer: null,
      boxRegion: null,
      freeBoxes: [], // une entrée par lootbox offerte : sa région, ou null
      ready: false, // a confirmé ses derniers achats avant le Conseil des 4
    })),
    history: [],
    processed: [],
  };
}

/** Champions encore jamais obtenus (les morts ne reviennent jamais) ni proposés ailleurs. */
export function availableChampions(run, allIds) {
  const taken = new Set();
  for (const p of run.players) {
    for (const c of p.champions) taken.add(c.id);
    // Les lootbox d'arène ne réservent rien : les petites régions seraient sinon vite bloquées.
    for (const id of [...(p.offer ?? []), ...(p.boxRegion ? [] : p.boxOffer ?? [])]) taken.add(id);
  }
  return allIds.filter((id) => !taken.has(id));
}

/** Les comptes Riot d'une place : celui inscrit à la création, puis les autres comptes du joueur. */
export const accountsOf = (player) => [player, ...(player.alts ?? [])];

/** Une partie ne compte avec un compte que s'il était lié à la place quand elle a commencé. */
export const playableAt = (account, time) => (account.since ?? 0) <= time && time < (account.until ?? Infinity);

/**
 * Remplace les comptes secondaires d'une place par ceux de son joueur. Un compte retiré est daté, pas effacé :
 * les parties déjà jouées avec lui comptent encore, sinon il suffirait de le dissocier pour annuler une défaite.
 */
export function setAlternates(run, index, accounts, now = Date.now()) {
  const player = getPlayer(run, index);
  const before = player.alts ?? [];
  const wanted = accounts.filter((a) => !run.players.some((p) => p.puuid === a.puuid));
  const kept = before.map((old) => {
    if (wanted.some((a) => a.puuid === old.puuid)) {
      const { until, ...active } = old;
      return active;
    }
    return { ...old, until: old.until ?? now };
  });
  const added = wanted.filter((a) => !before.some((old) => old.puuid === a.puuid))
    .map((a) => ({ puuid: a.puuid, riotId: a.riotId, since: now }));
  player.alts = [...kept, ...added];
  return added;
}

/**
 * Confie une place à un autre joueur, qui hérite de tout : champions, morts compris, bourse, lootbox et rôle.
 * Les anciens comptes sont datés : une partie lancée avant le remplacement compte encore avec eux.
 */
export function replacePlayer(run, index, { puuid, riotId }, now = Date.now()) {
  if (run.status !== 'draft' && run.status !== 'active') throw new GameError('La run est terminée.');
  const player = getPlayer(run, index);
  const taken = run.players.some((p, i) => (i === index
    ? p.puuid === puuid
    : accountsOf(p).some((a) => a.puuid === puuid && !a.until)));
  if (taken) throw new GameError(`${riotId} est déjà dans l’équipe.`);
  const retired = accountsOf(player).filter((a) => a.puuid !== puuid)
    .map((a) => ({ puuid: a.puuid, riotId: a.riotId, since: a.since, until: a.until ?? now }));
  // Le remplaçant fait ses propres achats avant le Conseil.
  Object.assign(player, { puuid, riotId, since: now, alts: retired, ready: false });
}

export const aliveChampions = (player) => player.champions.filter((c) => !c.diedAt);

function getPlayer(run, index) {
  const player = run.players[index];
  if (!player) throw new GameError('Joueur inconnu.');
  return player;
}

function draw(pool, count, rng) {
  const copy = [...pool];
  const out = [];
  while (out.length < count && copy.length) out.push(copy.splice(rng(copy.length), 1)[0]);
  return out;
}

export const isRoleLocked = (run) => run.settings.mode === 'role';

/** Mode facile : chaque joueur choisit son poste avant sa première roulette, un poste par joueur. */
export function chooseRole(run, index, role) {
  if (!isRoleLocked(run) || run.status !== 'draft') throw new GameError('Le rôle ne peut pas être choisi maintenant.');
  const player = getPlayer(run, index);
  if (!ROLES.includes(role)) throw new GameError('Rôle inconnu.');
  if (player.offer || player.champions.length) throw new GameError('Ta draft a commencé : ton rôle est définitif.');
  if (run.players.some((p) => p !== player && p.role === role)) throw new GameError('Ce rôle est déjà pris.');
  player.role = role;
}

/** Les champions qu'un joueur peut obtenir : tous, ou ceux de son poste en mode facile. */
export function championPool(run, index, allIds, championRoles) {
  if (!isRoleLocked(run)) return allIds;
  const { role } = getPlayer(run, index);
  if (!role) throw new GameError('Choisis d’abord ton rôle.');
  return allIds.filter((id) => championRoles[id]?.includes(role));
}

/** Un joueur qui a tiré sur sa liste a un starter de moins. */
export const startersOf = (player) => (player.wished ? STARTERS - 1 : STARTERS);

function startIfDrafted(run, now) {
  if (!run.players.every((p) => p.champions.length >= startersOf(p))) return;
  run.status = 'active';
  run.activeAt = now;
  if (isHard(run)) run.roles = rollRoles(now);
}

/**
 * À la place d'une roulette, un joueur désigne 3 champions et en reçoit un au hasard.
 * En échange il aura un starter en moins : une seule fois, et tant qu'il lui reste ce starter à perdre.
 */
export function drawFromWishlist(run, index, wishes, allIds, rng = randomInt, now = Date.now()) {
  if (run.status !== 'draft') throw new GameError('La draft est terminée.');
  const player = getPlayer(run, index);
  if (player.wished) throw new GameError('Tu as déjà utilisé ta liste.');
  // Pas pendant une roulette ouverte : la liste ne sert pas à esquiver un mauvais tirage.
  if (player.offer) throw new GameError('Choisis d’abord un champion de ta roulette.');
  if (player.champions.length >= STARTERS - 1) throw new GameError('Il est trop tard pour utiliser ta liste.');
  if (!Array.isArray(wishes) || wishes.length !== WISH_SIZE || new Set(wishes).size !== WISH_SIZE) {
    throw new GameError(`Choisis ${WISH_SIZE} champions différents.`);
  }
  const available = new Set(availableChampions(run, allIds));
  if (!wishes.every((id) => available.has(id))) throw new GameError('L’un de ces champions n’est pas disponible.');
  const championId = wishes[rng(WISH_SIZE)];
  player.wished = true;
  obtain(player, championId, 'starter', now);
  startIfDrafted(run, now);
  return championId;
}

export function spinRoulette(run, index, allIds, rng = randomInt) {
  if (run.status !== 'draft') throw new GameError('La draft est terminée.');
  const player = getPlayer(run, index);
  if (player.champions.length >= startersOf(player)) throw new GameError('Ce joueur a déjà tous ses starters.');
  // Le tirage est conservé : recharger la page ne permet pas de relancer.
  player.offer ??= draw(availableChampions(run, allIds), ROULETTE_SIZE, rng);
  return player.offer;
}

export function pickStarter(run, index, championId, now = Date.now()) {
  if (run.status !== 'draft') throw new GameError('La draft est terminée.');
  const player = getPlayer(run, index);
  if (!player.offer?.includes(championId)) throw new GameError('Ce champion n’est pas dans la roulette.');
  player.champions.push({ id: championId, source: 'starter', obtainedAt: now, diedAt: null });
  player.offer = null;
  startIfDrafted(run, now);
}

export const isHard = (run) => run.settings.mode === 'hard';

export const rollRoles = (now = Date.now(), rng = randomInt) => ({ list: draw(ROLES, ROLES.length, rng), at: now });

function requireActive(run) {
  if (run.status !== 'active') throw new GameError('La run n’est pas en cours.');
}

/** Les 8 badges sont gagnés : on est au Conseil des 4 ou face au Maître. */
export const isLeague = (run) => run.stages[currentStageIndex(run)]?.type === 'league';

/** La dernière boutique : entre le 8e badge et la confirmation de tous les joueurs. */
export const isShopping = (run) => run.status === 'active' && !run.leagueAt && isLeague(run);

/** Pendant la dernière boutique on achète tant qu'on n'a pas confirmé ; ensuite elle ferme pour de bon. */
function requireShop(run, player) {
  requireActive(run);
  if (!isLeague(run)) return;
  if (run.leagueAt) throw new GameError('La boutique est fermée depuis le début du Conseil des 4.');
  if (player.ready) throw new GameError('Tu as déjà confirmé tes achats.');
}

/** Un joueur a fini ses achats ; quand tous ont confirmé, le Conseil des 4 commence. */
export function confirmShop(run, index, now = Date.now()) {
  if (!isShopping(run)) throw new GameError('Il n’y a rien à confirmer.');
  const player = getPlayer(run, index);
  if (player.boxOffer || player.freeBoxes.length) throw new GameError('Ouvre d’abord toutes tes lootbox.');
  if (!aliveChampions(player).length) throw new GameError('Il te faut au moins un champion vivant.');
  player.ready = true;
  if (run.players.every((p) => p.ready)) run.leagueAt = now;
}

function pay(player, cost) {
  if (player.wallet < cost) throw new GameError(`Il faut ${cost} PokéDollars.`);
  player.wallet -= cost;
}

const obtain = (player, id, source, now) => player.champions.push({ id, source, obtainedAt: now, diedAt: null });

export const directCost = (run) => Math.ceil(run.settings.boxCost * DIRECT_FACTOR);
export const regionCost = (run) => Math.ceil(run.settings.boxCost * REGION_FACTOR);

/**
 * Ouvre une lootbox (offerte s'il en reste, payante sinon) et propose 3 champions.
 * Tant qu'aucun n'est choisi, le tirage reste le même.
 * regions : { identifiant du champion : région }
 */
export function openBox(run, index, allIds, regions = {}, rng = randomInt) {
  requireActive(run);
  const player = getPlayer(run, index);
  if (player.boxOffer) return player.boxOffer;
  requireShop(run, player);
  const free = player.freeBoxes.length > 0;
  const wanted = free ? player.freeBoxes[0] : null;
  const all = availableChampions(run, allIds);
  const local = wanted ? all.filter((id) => regions[id] === wanted) : [];
  // Région épuisée : la lootbox s'ouvre à tous les champions.
  const offer = draw(local.length ? local : all, BOX_SIZE, rng);
  if (!offer.length) throw new GameError('Plus aucun champion disponible.');
  if (free) player.freeBoxes.shift();
  else pay(player, run.settings.boxCost);
  player.boxOffer = offer;
  player.boxRegion = local.length ? wanted : null;
  return offer;
}

/** Lootbox d'une région au choix, 1,5 fois le prix. Comme celles d'arène, elle ne réserve pas ses champions. */
export function buyRegionBox(run, index, region, allIds, regions, rng = randomInt) {
  const player = getPlayer(run, index);
  requireShop(run, player);
  if (player.boxOffer) throw new GameError('Choisis d’abord un champion de ta lootbox ouverte.');
  const local = availableChampions(run, allIds).filter((id) => region && regions[id] === region);
  if (!local.length) throw new GameError('Plus aucun champion disponible dans cette région.');
  pay(player, regionCost(run));
  player.boxOffer = draw(local, BOX_SIZE, rng);
  player.boxRegion = region;
  return player.boxOffer;
}

export function pickFromBox(run, index, championId, now = Date.now()) {
  requireActive(run);
  const player = getPlayer(run, index);
  if (!player.boxOffer?.includes(championId)) throw new GameError('Ce champion n’est pas dans ta lootbox.');
  obtain(player, championId, 'box', now);
  player.boxOffer = null;
  player.boxRegion = null;
  removeFromOffers(run, championId);
}

/** Achat d'un champion précis, 2,5 fois le prix d'une lootbox. */
export function buyChampion(run, index, championId, allIds, now = Date.now()) {
  const player = getPlayer(run, index);
  requireShop(run, player);
  if (!availableChampions(run, allIds).includes(championId)) throw new GameError('Ce champion n’est pas disponible.');
  pay(player, directCost(run));
  obtain(player, championId, 'direct', now);
  removeFromOffers(run, championId);
}

export function currentStageIndex(run) {
  let remaining = run.wins;
  for (let i = 0; i < run.stages.length; i++) {
    if (remaining < run.stages[i].wins) return i;
    remaining -= run.stages[i].wins;
  }
  return run.stages.length;
}

/**
 * Applique le résultat d'une partie jouée par tous les joueurs de la run.
 * match = { id, start, end, win, picks: [championId dans l'ordre des joueurs], positions: [poste joué] }
 * match.scores : une note par joueur, seulement avec le bonus de performance.
 * match.mateScores : en solo et en duo, les notes des autres coéquipiers de la partie, auxquels les joueurs sont comparés.
 */
export function applyMatch(run, match, now = Date.now()) {
  if (run.status !== 'active') return null;
  // Au Conseil, rien ne compte avant la fin de la dernière boutique : ni victoire, ni défaite.
  if (isLeague(run) && !(match.start >= run.leagueAt && run.leagueAt)) return null;
  const lines = run.players.map((player, i) => {
    const championId = match.picks[i];
    const owned = player.champions.find(
      (c) => c.id === championId && !c.diedAt && c.obtainedAt <= match.start,
    );
    const role = isHard(run) ? run.roles.list[i] : null;
    const played = match.positions?.[i] || null; // Riot ne le renseigne pas toujours : pas de sanction dans ce cas
    return { player, championId, owned, role, played, wrongRole: Boolean(role && played && played !== role), points: 0, rank: null, died: [] };
  });
  // Mode difficile : une partie lancée avant le tirage n'a pas pu respecter les rôles.
  const early = isHard(run) && match.start < run.roles.at;
  const illegal = early || lines.some((l) => !l.owned || l.wrongRole);
  const stageIndex = currentStageIndex(run);
  const stage = run.stages[stageIndex];
  let result;
  let freeBox = null;

  if (match.win && illegal) {
    result = 'invalid';
  } else if (match.win) {
    result = 'win';
    run.wins += 1;
    awardPoints(run, true, lines, match);
    // Arène terminée : chaque joueur reçoit une lootbox des champions de sa région.
    if (stage.type === 'arena' && currentStageIndex(run) > stageIndex) {
      freeBox = stage.region;
      for (const p of run.players) p.freeBoxes.push(freeBox);
    }
  } else {
    result = 'loss';
    run.losses += 1;
    awardPoints(run, false, lines, match);
    // C'est toujours le champion joué qui meurt, même s'il n'était pas autorisé.
    for (const l of lines) {
      let owner = l;
      let victim = l.owned;
      if (!victim) {
        owner = lines.find((o) => o.player.champions.some((c) => c.id === l.championId)) ?? l;
        victim = owner.player.champions.find((c) => c.id === l.championId);
        if (!victim) {
          // Jamais obtenu : il rejoint le cimetière du joueur et ne pourra plus être tiré.
          victim = { id: l.championId, source: 'played', obtainedAt: match.end, diedAt: null };
          l.player.champions.push(victim);
          removeFromOffers(run, victim.id);
        }
      }
      if (!victim.diedAt) {
        victim.diedAt = match.end;
        owner.died.push(victim.id);
      }
    }
  }

  const entry = {
    matchId: match.id,
    end: match.end,
    result,
    stage: stage.name,
    freeBox,
    early,
    players: lines.map((l) => ({
      riotId: match.riotIds?.[lines.indexOf(l)] ?? l.player.riotId,
      championId: l.championId,
      illegal: !l.owned,
      role: l.role,
      played: l.played,
      wrongRole: l.wrongRole,
      points: l.points,
      rank: l.rank,
      score: match.scores && run.settings.bonus ? match.scores[lines.indexOf(l)] : null,
      died: l.died,
    })),
  };
  run.history.unshift(entry);
  if (isHard(run)) {
    run.roles = rollRoles(now);
  }
  checkEnd(run, match.end);
  return entry;
}

/**
 * Victoire : les mêmes PokéDollars pour tous ; avec le bonus, le meilleur en gagne plus et le moins bon moins.
 * Défaite : rien, sauf avec le bonus une compensation pour le meilleur (s'il jouait un champion autorisé).
 */
function awardPoints(run, win, lines, { scores, mateScores = [] }) {
  // Les coéquipiers hors run sont notés après les joueurs : ils peuvent prendre une place, sans rien gagner.
  const all = run.settings.bonus && scores ? [...scores, ...mateScores] : [];
  // Seul, il n'y a personne à qui se comparer : pas de classement.
  const ranked = all.length > 1;
  const best = ranked ? all.indexOf(Math.max(...all)) : -1;
  // lastIndexOf : à égalité parfaite, le meilleur et le moins bon restent deux joueurs différents.
  const worst = ranked ? all.lastIndexOf(Math.min(...all)) : -1;
  lines.forEach((l, i) => {
    let factor = win ? 1 : 0;
    if (i === best && (win || l.owned)) {
      factor = win ? BEST_FACTOR : DEFEAT_BEST_FACTOR;
      l.rank = 'best';
    } else if (i === worst && win) {
      factor = WORST_FACTOR;
      l.rank = 'worst';
    }
    l.points = Math.round(WIN_POINTS * factor);
    l.player.wallet += l.points;
  });
}

/** Un champion obtenu ou mort disparaît des lootbox en attente ; une lootbox vidée est rendue. */
function removeFromOffers(run, championId) {
  for (const p of run.players) {
    if (!p.boxOffer?.includes(championId)) continue;
    p.boxOffer = p.boxOffer.filter((id) => id !== championId);
    if (!p.boxOffer.length) {
      p.freeBoxes.unshift(p.boxRegion);
      p.boxOffer = null;
      p.boxRegion = null;
    }
  }
}

export function checkEnd(run, now = Date.now()) {
  if (run.status !== 'active') return;
  if (currentStageIndex(run) >= run.stages.length) {
    run.status = 'won';
    run.endedAt = now;
  } else if (run.players.some((p) => !aliveChampions(p).length
    // Une fois la boutique fermée, plus rien ne peut ramener un champion.
    && (run.leagueAt || (!p.boxOffer && !p.freeBoxes.length && p.wallet < run.settings.boxCost)))) {
    run.status = 'lost';
    run.endedAt = now;
  }
}

/** Met à niveau les runs enregistrées avant les lootbox par région. */
export function migrateRun(run) {
  // Les runs créées quand le prix était réglable passent au prix unique.
  run.settings.boxCost = BOX_COST;
  run.settings.queue ??= 'flex';
  // Une run qui avait déjà battu un membre du Conseil ne repasse pas par la dernière boutique.
  const arenaWins = run.stages.reduce((total, s) => total + (s.type === 'arena' ? s.wins : 0), 0);
  run.leagueAt ??= run.wins > arenaWins ? run.activeAt : null;
  for (const p of run.players) {
    if (!Array.isArray(p.freeBoxes)) p.freeBoxes = Array(p.freeBoxes ?? 0).fill(null);
    p.boxRegion ??= null;
  }
  // Les runs déjà commencées gardent leurs étapes ; seuls les noms de badges suivent.
  for (const stage of run.stages) {
    if (stage.type !== 'arena') continue;
    stage.region ??= TERRITORIES.find((t) => t.arena === stage.name)?.region;
    stage.badge = TERRITORIES.find((t) => t.region === stage.region)?.badge ?? stage.badge;
  }
  return run;
}

export function abandonRun(run, now = Date.now()) {
  if (run.status !== 'draft' && run.status !== 'active') throw new GameError('La run est déjà terminée.');
  run.status = 'abandoned';
  run.endedAt = now;
}
