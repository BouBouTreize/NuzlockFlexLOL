import test from 'node:test';
import assert from 'node:assert/strict';
import { canManage, seatOf, viewFor } from '../src/access.js';
import { findSession, login, openSession, register } from '../src/auth.js';
import { availableChampions, confirmShop, ARENA_REGIONS, migrateRun, aliveChampions, applyMatch, buildStages, buyChampion, buyRegionBox, championPool, chooseRole, drawFromWishlist, replacePlayer, setAlternates, createRun, openBox, pickFromBox, pickStarter, spinRoulette } from '../src/game.js';
import { scorePlayers } from '../src/performance.js';
import { readMatch, syncRun } from '../src/sync.js';

const ids = Array.from({ length: 60 }, (_, i) => i + 1);

function newRun() {
  return createRun({
    name: 't',
    region: 'euw1',
    players: [0, 1, 2, 3, 4].map((i) => ({ puuid: `p${i}`, riotId: `J${i}#EUW` })),
  }, 0);
}

function draftedRun() {
  const run = newRun();
  for (let i = 0; i < 5; i++) {
    for (let s = 0; s < 3; s++) pickStarter(run, i, spinRoulette(run, i, ids)[0], 1000);
  }
  return run;
}

const match = (run, win, n = 0) => ({
  id: `m${win}${n}`, start: 2000 + n, end: 3000 + n, win,
  picks: run.players.map((p) => aliveChampions(p)[0]?.id ?? 999),
});

test('la roulette propose 5 champions et ne se relance pas', () => {
  const run = newRun();
  const offer = spinRoulette(run, 0, ids);
  assert.equal(offer.length, 5);
  assert.deepEqual(spinRoulette(run, 0, ids), offer);
  assert.ok(spinRoulette(run, 1, ids).every((id) => !offer.includes(id)));
  assert.throws(() => pickStarter(run, 0, 999));
});

test('la run démarre après 15 starters uniques', () => {
  const run = draftedRun();
  assert.equal(run.status, 'active');
  assert.equal(new Set(run.players.flatMap((p) => p.champions.map((c) => c.id))).size, 15);
});

test('victoire : progression et monnaie, puis lootbox', () => {
  const run = draftedRun();
  for (let n = 1; n <= 3; n++) applyMatch(run, match(run, true, n));
  assert.equal(run.wins, 3);
  assert.equal(run.players[0].wallet, 60);
  run.players[0].freeBoxes = []; // on teste ici la lootbox payante
  const offer = openBox(run, 0, ids);
  assert.equal(offer.length, 3);
  assert.deepEqual(openBox(run, 0, ids), offer); // ni relance ni double paiement
  assert.equal(run.players[0].wallet, 40);
  assert.throws(() => pickFromBox(run, 0, 999));
  pickFromBox(run, 0, offer[1]);
  assert.equal(run.players[0].champions.length, 4);
  run.players[0].wallet = 19; // une lootbox coûte 20 PokéDollars
  assert.throws(() => openBox(run, 0, ids), /20 PokéDollars/);
});

test('trois défaites sans monnaie terminent la run', () => {
  const run = draftedRun();
  for (let n = 0; n < 3; n++) applyMatch(run, match(run, false, n));
  assert.equal(run.status, 'lost');
  assert.equal(aliveChampions(run.players[0]).length, 0);
});

test('une victoire avec un champion non autorisé ne compte pas', () => {
  const run = draftedRun();
  const m = match(run, true);
  m.picks[2] = 999;
  assert.equal(applyMatch(run, m).result, 'invalid');
  assert.equal(run.wins, 0);
  assert.equal(run.players[0].wallet, 0);
});

test('défaite : seuls les champions joués meurent, même non autorisés', () => {
  const run = draftedRun();
  const m = match(run, false);
  m.picks[2] = 999;
  applyMatch(run, m);
  assert.equal(aliveChampions(run.players[2]).length, 3);
  assert.ok(run.players[2].champions.find((c) => c.id === 999).diedAt);
  assert.equal(aliveChampions(run.players[0]).length, 2);
  assert.ok(run.players[0].champions.find((c) => c.id === m.picks[0]).diedAt);
});

/** 8 arènes, la dernière boutique, puis les 5 combats de la Ligue. */
function winEverything(run) {
  for (let n = 0; n < 8; n++) applyMatch(run, match(run, true, n));
  run.players.forEach((p, i) => { p.freeBoxes = []; confirmShop(run, i, 2008); });
  for (let n = 8; n < 13; n++) applyMatch(run, match(run, true, n));
}

test('13 victoires remportent la Ligue', () => {
  const run = draftedRun();
  winEverything(run);
  assert.equal(run.status, 'won');
});

test('synchro : applique une seule fois, ignore les parties incomplètes', async () => {
  const run = draftedRun();
  const dto = (id, count) => ({
    metadata: { matchId: id },
    info: {
      queueId: 440, gameStartTimestamp: 5000, gameEndTimestamp: 6000, gameDuration: 1800,
      participants: run.players.slice(0, count).map((p) => ({ puuid: p.puuid, teamId: 100, championId: p.champions[0].id, win: true })),
    },
  });
  let matches = { full: dto('full', 5) };
  const riot = { getMatchIds: async () => Object.keys(matches), getMatch: async (_r, id) => matches[id] };
  await syncRun(run, riot, () => 10_000);
  await syncRun(run, riot, () => 20_000);
  assert.equal(run.wins, 1);
  assert.equal(run.players[0].wallet, 20);

  matches = { duo: dto('duo', 2) };
  await syncRun(run, riot, () => 40_000);
  assert.equal(run.wins, 1);
  assert.ok(run.processed.includes('duo'));
});

test('bonus de performance : meilleur x1,5, moins bon x0,75, compensation en défaite', () => {
  const run = draftedRun();
  run.settings.bonus = true;
  const scores = [40, 80, 10, 50, 30];
  const won = applyMatch(run, { ...match(run, true, 1), scores });
  assert.deepEqual(won.players.map((p) => p.points), [20, 30, 15, 20, 20]);
  assert.deepEqual(won.players.map((p) => p.rank), [null, 'best', 'worst', null, null]);
  const lost = applyMatch(run, { ...match(run, false, 2), scores });
  assert.deepEqual(lost.players.map((p) => p.points), [0, 10, 0, 0, 0]);
  assert.equal(run.players[1].wallet, 40);
  run.settings.bonus = false;
  assert.deepEqual(applyMatch(run, { ...match(run, true, 3), scores }).players.map((p) => p.points), [20, 20, 20, 20, 20]);
});

/** Partie de 10 minutes : le premier joueur domine sa lane, tue et inflige les dégâts ; le dernier meurt. */
function ratedGame() {
  const positions = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const participants = Array.from({ length: 10 }, (_, i) => ({ participantId: i + 1, puuid: `p${i}`, teamId: i < 5 ? 100 : 200, teamPosition: positions[i % 5] }));
  const frame = (minute) => ({
    timestamp: minute * 60_000,
    participantFrames: Object.fromEntries(participants.map((p) => [p.participantId, {
      totalGold: minute * (p.participantId === 1 ? 500 : 300),
      xp: minute * 300,
      damageStats: { totalDamageDoneToChampions: minute * (p.participantId === 1 ? 900 : 300) },
    }])),
    events: [3, 8].includes(minute) ? [{ type: 'CHAMPION_KILL', timestamp: minute * 60_000, killerId: 1, victimId: 10, assistingParticipantIds: [2] }] : [],
  });
  return { match: { info: { participants } }, timeline: { info: { frames: Array.from({ length: 11 }, (_, m) => frame(m)) } } };
}

test('note : moyenne par tranches de 5 minutes, ou statistiques de fin de partie', () => {
  const { match: game, timeline } = ratedGame();
  const team = ['p0', 'p1', 'p2', 'p3', 'p4'];
  const scores = scorePlayers(game, timeline, team);
  assert.equal(Math.max(...scores), scores[0]);
  assert.ok(scores[1] > scores[2]); // les assists comptent
  assert.ok(scores.every((s) => s >= -10 && s <= 100));
  game.info.participants.forEach((p, i) => Object.assign(p, { kills: i === 3 ? 10 : 0, assists: 0, deaths: 1, totalDamageDealtToChampions: i === 3 ? 9000 : 1000 }));
  const summary = scorePlayers(game, null, team);
  assert.equal(Math.max(...summary), summary[3]);
});

/** Base en mémoire, limitée à ce qu'utilisent les comptes. */
function fakeDb() {
  const users = [];
  const sessions = new Map();
  return {
    users,
    sessions,
    findUserByName: async (name) => users.find((u) => u.username.toLowerCase() === name.toLowerCase()) ?? null,
    async createUser(user) {
      if (await this.findUserByName(user.username)) return false;
      users.push(user);
      return true;
    },
    addSession: async (userId, hash, expires) => { sessions.set(hash, { userId, expires }); },
    findUserBySession: async (hash, now) => {
      const session = sessions.get(hash);
      return session && session.expires > now ? users.find((u) => u.id === session.userId) : null;
    },
  };
}

test('comptes : mot de passe, session et identifiant unique', async () => {
  const db = fakeDb();
  const user = await register(db, 'Alex', 'motdepasse');
  await assert.rejects(register(db, 'alex', 'motdepasse'));
  await assert.rejects(login(db, 'Alex', 'mauvais-mdp'));
  assert.equal(await login(db, 'alex', 'motdepasse'), user);
  const token = await openSession(db, user, 0);
  assert.equal(await findSession(db, token, 1), user);
  assert.equal(await findSession(db, 'autre', 1), null);
  assert.equal(await findSession(db, token, Number.MAX_SAFE_INTEGER), null);
  const stored = JSON.stringify([db.users, [...db.sessions]]);
  assert.ok(!stored.includes(token) && !stored.includes('motdepasse'));
});

test('accès : bourse et roulette privées, abandon réservé au créateur', () => {
  const run = newRun();
  run.ownerId = 'u0';
  spinRoulette(run, 0, ids);
  const me = { id: 'u0', riots: [{ puuid: 'p0' }] };
  const mate = { id: 'u1', riots: [{ puuid: 'p1' }] };
  const other = viewFor(run, mate, () => true);
  assert.equal(other.you, 1);
  assert.ok(!('offer' in other.players[0]) && !('wallet' in other.players[0]));
  assert.equal(viewFor(run, me, () => true).players[0].offer.length, 5);
  assert.equal(seatOf(run, { id: 'x', riots: [{ puuid: 'inconnu' }] }), -1);
  assert.ok(canManage(run, me) && !canManage(run, mate));
});

test('champion au choix : 2,5 fois le prix, jamais un champion déjà pris', () => {
  const run = draftedRun();
  const free = availableChampions(run, ids)[0]; // les starters sont tirés au hasard
  run.players[0].wallet = 49;
  assert.throws(() => buyChampion(run, 0, free, ids));
  run.players[0].wallet = 50;
  assert.throws(() => buyChampion(run, 0, run.players[1].champions[0].id, ids));
  buyChampion(run, 0, free, ids);
  assert.equal(run.players[0].wallet, 0);
  assert.ok(aliveChampions(run.players[0]).some((c) => c.id === free));
});

test('la run n’est pas perdue tant qu’une lootbox payée attend', () => {
  const run = draftedRun();
  run.players[0].wallet = 50;
  openBox(run, 0, ids);
  for (let n = 0; n < 3; n++) {
    run.players.slice(1).forEach((p) => { p.wallet = 500; });
    applyMatch(run, match(run, false, n));
  }
  assert.equal(run.status, 'active');
});

test('fin d’arène : une lootbox gratuite par joueur, utilisée avant les PokéDollars', () => {
  const drafted = draftedRun();
  drafted.stages = buildStages(2);
  applyMatch(drafted, match(drafted, true, 1));
  assert.equal(drafted.players[0].freeBoxes.length, 0);
  applyMatch(drafted, match(drafted, true, 2));
  assert.ok(drafted.players.every((p) => p.freeBoxes[0] === drafted.stages[0].region));
  openBox(drafted, 0, ids);
  assert.equal(drafted.players[0].freeBoxes.length, 0);
  assert.equal(drafted.players[0].wallet, 40);
});

test('pas de lootbox gratuite pendant la Ligue', () => {
  const run = draftedRun();
  for (let n = 0; n < 8; n++) applyMatch(run, match(run, true, n));
  const earned = run.stages.slice(0, 8).map((s) => s.region);
  assert.deepEqual(run.players[0].freeBoxes, earned);
  run.players.forEach((p, i) => { p.freeBoxes = []; confirmShop(run, i, 2008); });
  for (let n = 8; n < 13; n++) applyMatch(run, match(run, true, n));
  assert.ok(run.players.every((p) => !p.freeBoxes.length));
});

test('lootbox d’arène : uniquement la région, premier arrivé premier servi', () => {
  const run = draftedRun();
  const [a, b] = availableChampions(run, ids); // les starters sont tirés au hasard
  const regions = { [a]: 'demacia', [b]: 'demacia' };
  const both = [a, b].sort((x, y) => x - y);
  const sorted = (offer) => [...offer].sort((x, y) => x - y);
  run.players.forEach((p) => { p.freeBoxes = ['demacia']; });
  assert.deepEqual(sorted(openBox(run, 0, ids, regions)), both);
  assert.deepEqual(sorted(openBox(run, 1, ids, regions)), both);
  openBox(run, 2, ids, regions);
  pickFromBox(run, 0, a);
  assert.deepEqual(run.players[1].boxOffer, [b]);
  pickFromBox(run, 1, b);
  // La lootbox vidée est rendue, puis s'ouvre à tous : la région est épuisée.
  assert.deepEqual(run.players[2].freeBoxes, ['demacia']);
  assert.equal(openBox(run, 2, ids, regions).length, 3);
  assert.equal(run.players[2].boxRegion, null);
});

test('les anciennes lootbox gratuites sont conservées', () => {
  const run = newRun();
  run.players[0].freeBoxes = 2;
  assert.deepEqual(migrateRun(run).players[0].freeBoxes, [null, null]);
});

test('arènes et Conseil tirés parmi les 12 régions, anciennes runs inchangées', () => {
  const councils = new Set();
  for (let i = 0; i < 20; i++) {
    const stages = buildStages(3);
    assert.deepEqual(stages.slice(0, 12).map((s) => s.region).sort(), [...ARENA_REGIONS].sort());
    assert.deepEqual(stages.map((s) => s.wins), [...Array(8).fill(3), ...Array(5).fill(1)]);
    assert.ok(stages.slice(8, 12).every((s) => s.type === 'league' && s.name.startsWith('Conseil des 4 : ')));
    assert.equal(stages.at(-1).name, 'Maître de la Ligue');
    councils.add(stages.slice(8, 12).map((s) => s.region).sort().join());
  }
  assert.ok(councils.size > 1);
  const old = newRun();
  old.stages = buildStages(1, () => 0);
  old.stages.forEach((s) => { delete s.region; s.badge &&= 'ancien'; });
  const stages = migrateRun(old).stages.slice(0, 8);
  assert.deepEqual(stages.map((s) => s.region), ARENA_REGIONS.slice(0, 8));
  assert.equal(stages[6].badge, 'Badge Givre');
});

test('mode difficile : rôles tirés, vérifiés puis retirés', () => {
  const players = [0, 1, 2, 3, 4].map((i) => ({ puuid: `p${i}`, riotId: `J${i}#EUW` }));
  const run = createRun({ name: 'dur', region: 'euw1', players, winsPerArena: 5, mode: 'hard' }, 0);
  const all = Array.from({ length: 100 }, (_, i) => i + 1);
  for (let s = 0; s < 3; s++) for (let p = 0; p < 5; p++) pickStarter(run, p, spinRoulette(run, p, all)[0], 1000);
  assert.equal(new Set(run.roles.list).size, 5);
  const game = (id, start, positions) => ({ id, start, end: start + 100, win: true, positions, picks: run.players.map((p) => p.champions[0].id) });

  assert.equal(applyMatch(run, game('ok', 2000, [...run.roles.list]), 3000).result, 'win');
  assert.equal(run.roles.at, 3000);
  const swapped = [...run.roles.list];
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  const bad = applyMatch(run, game('inverse', 4000, swapped), 5000);
  assert.equal(bad.result, 'invalid');
  assert.deepEqual(bad.players.map((p) => p.wrongRole), [true, true, false, false, false]);
  const early = applyMatch(run, game('hative', 4500, [...run.roles.list]), 6000);
  assert.equal(early.result, 'invalid');
  assert.equal(early.early, true);
  assert.equal(applyMatch(run, game('sans-poste', 7000, ['', '', '', '', '']), 8000).result, 'win');
});

test('mode facile : aucun rôle imposé', () => {
  const run = draftedRun();
  assert.equal(run.roles, null);
});

test('lootbox d’une région : 1,5 fois le prix, uniquement cette région', () => {
  const run = draftedRun();
  const all = Array.from({ length: 100 }, (_, i) => i + 1);
  const regions = Object.fromEntries(all.map((id) => [id, id > 98 ? 'void' : 'ionia']));
  const player = run.players[0];
  player.wallet = 29;
  assert.throws(() => buyRegionBox(run, 0, 'void', all, regions), /30 PokéDollars/);
  player.wallet = 200;
  assert.throws(() => buyRegionBox(run, 0, 'nulle-part', all, regions), /Plus aucun/);
  assert.equal(player.wallet, 200);
  assert.deepEqual([...buyRegionBox(run, 0, 'void', all, regions)].sort((a, b) => a - b), [99, 100]);
  assert.equal(player.wallet, 170);
  assert.equal(player.boxRegion, 'void');
  assert.throws(() => buyRegionBox(run, 0, 'ionia', all, regions), /ouverte/);
  pickFromBox(run, 0, 99);
  assert.equal(player.boxOffer, null);
});

test('mode facile : chacun un rôle différent, et seulement ses champions', () => {
  const players = Array.from({ length: 5 }, (_, i) => ({ puuid: `p${i}`, riotId: `J${i}#EUW` }));
  const run = createRun({ name: 'facile', region: 'euw1', players, mode: 'role' }, 0);
  const all = Array.from({ length: 40 }, (_, i) => i + 1);
  const roles = Object.fromEntries(all.map((id) => [id, [id <= 20 ? 'TOP' : 'JUNGLE']]));
  assert.throws(() => championPool(run, 0, all, roles), /rôle/);
  chooseRole(run, 0, 'TOP');
  assert.throws(() => chooseRole(run, 1, 'TOP'), /déjà pris/);
  chooseRole(run, 1, 'JUNGLE');
  assert.ok(spinRoulette(run, 0, championPool(run, 0, all, roles)).every((id) => id <= 20));
  assert.throws(() => chooseRole(run, 0, 'MIDDLE'), /définitif/);
  assert.ok(spinRoulette(run, 1, championPool(run, 1, all, roles)).every((id) => id > 20));
});

test('comptes multiples : la partie compte avec un compte secondaire, mais pas avant son ajout', async () => {
  const run = draftedRun();
  setAlternates(run, 0, [{ puuid: 'smurf', riotId: 'Smurf#EUW' }], 5000);
  assert.equal(seatOf(run, { riots: [{ puuid: 'smurf' }] }), 0);
  const puuids = ['smurf', 'p1', 'p2', 'p3', 'p4'];
  const match = (id, start) => ({
    metadata: { matchId: id },
    info: {
      queueId: 440, gameStartTimestamp: start, gameEndTimestamp: start + 1, gameDuration: 1800,
      participants: puuids.map((puuid, i) => ({ puuid, teamId: 100, championId: run.players[i].champions[0].id, win: true })),
    },
  });
  const matches = { avant: match('avant', 4000), apres: match('apres', 6000) };
  const riot = { getMatchIds: async () => Object.keys(matches), getMatch: async (_r, id) => matches[id] };
  await syncRun(run, riot, () => 10_000);
  assert.equal(run.history.length, 1);
  assert.equal(run.history[0].matchId, 'apres');
  assert.equal(run.history[0].players[0].riotId, 'Smurf#EUW');
  // Dissocié : plus d'accès, mais le compte reste daté pour les parties déjà jouées.
  setAlternates(run, 0, [], 20_000);
  assert.equal(seatOf(run, { riots: [{ puuid: 'smurf' }] }), -1);
  assert.equal(run.players[0].alts[0].until, 20_000);
});

test('remplacement : le nouveau joueur hérite de la place, l’ancien perd l’accès', () => {
  const run = draftedRun();
  const champions = [...run.players[1].champions];
  run.players[1].wallet = 42;
  assert.throws(() => replacePlayer(run, 1, { puuid: 'p2', riotId: 'J2#EUW' }), /déjà dans l’équipe/);
  replacePlayer(run, 1, { puuid: 'neuf', riotId: 'Neuf#EUW' }, 5000);
  const player = run.players[1];
  assert.deepEqual(player.champions, champions);
  assert.equal(player.wallet, 42);
  assert.equal(seatOf(run, { riots: [{ puuid: 'neuf' }] }), 1);
  assert.equal(seatOf(run, { riots: [{ puuid: 'p1' }] }), -1);
  // Les parties lancées avant restent attribuées à l'ancien, les suivantes au nouveau.
  const participants = (second) => ['p0', second, 'p2', 'p3', 'p4'].map((puuid) => ({ puuid, teamId: 100, championId: 1, win: true }));
  const read = (second, start) => readMatch(run, { metadata: { matchId: 'm' }, info: { queueId: 440, gameStartTimestamp: start, gameDuration: 1800, participants: participants(second) } }).kind;
  assert.equal(read('p1', 4000), 'team');
  assert.equal(read('p1', 6000), 'partial');
  assert.equal(read('neuf', 4000), 'partial');
  assert.equal(read('neuf', 6000), 'team');
});

test('tirage sur liste : un des 3 choisis, et un starter en moins', () => {
  const players = Array.from({ length: 5 }, (_, i) => ({ puuid: `p${i}`, riotId: `J${i}#EUW` }));
  const run = createRun({ name: 'liste', region: 'euw1', players }, 0);
  const all = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.throws(() => drawFromWishlist(run, 0, [1, 2], all), /3 champions/);
  assert.throws(() => drawFromWishlist(run, 0, [1, 1, 2], all), /3 champions/);
  assert.throws(() => drawFromWishlist(run, 0, [1, 2, 999], all), /pas disponible/);
  assert.equal(drawFromWishlist(run, 0, [10, 20, 30], all, () => 1), 20);
  assert.throws(() => drawFromWishlist(run, 0, [40, 50, 60], all), /déjà utilisé/);
  pickStarter(run, 0, spinRoulette(run, 0, all)[0]);
  assert.throws(() => spinRoulette(run, 0, all), /tous ses starters/);
  // Encore possible après une roulette, mais ni pendant, ni après la deuxième.
  const offer = spinRoulette(run, 1, all);
  assert.throws(() => drawFromWishlist(run, 1, [40, 50, 60], all), /de ta roulette/);
  pickStarter(run, 1, offer[0]);
  const free = availableChampions(run, all).slice(0, 3);
  drawFromWishlist(run, 1, free, all);
  assert.throws(() => spinRoulette(run, 1, all), /tous ses starters/);
  for (let n = 0; n < 2; n++) pickStarter(run, 2, spinRoulette(run, 2, all)[0]);
  assert.throws(() => drawFromWishlist(run, 2, availableChampions(run, all).slice(0, 3), all), /trop tard/);
  pickStarter(run, 2, spinRoulette(run, 2, all)[0]);
  for (let i = 3; i < 5; i++) {
    for (let n = 0; n < 3; n++) pickStarter(run, i, spinRoulette(run, i, all)[0]);
  }
  assert.equal(run.status, 'active');
  assert.equal(run.players[0].champions.length, 2);
});

function soloRun(queue, bonus = false) {
  const run = createRun({ name: 'solo', region: 'euw1', players: [{ puuid: 'p0', riotId: 'J0#EUW' }], queue, bonus }, 0);
  for (let s = 0; s < 3; s++) pickStarter(run, 0, spinRoulette(run, 0, ids)[0], 1000);
  return run;
}

/** Une partie vue par Riot : le joueur de la run et 4 inconnus dans son équipe. */
const soloDto = (run, queueId, kills = 0) => ({
  metadata: { matchId: `solo${queueId}` },
  info: {
    queueId, gameStartTimestamp: 2000, gameEndTimestamp: 3000, gameDuration: 1800,
    participants: ['p0', 'a', 'b', 'c', 'd'].map((puuid, i) => ({
      puuid, teamId: 100, win: true, teamPosition: '',
      championId: i ? 999 : aliveChampions(run.players[0])[0].id,
      kills: i ? 5 : kills, assists: i ? 5 : kills, deaths: 3, totalDamageDealtToChampions: i ? 10000 : kills * 2000,
    })),
  },
});

test('solo : démarre à un seul joueur, qui ne compte que sa file', () => {
  for (const [queue, queueId, other] of [['ranked', 420, 400], ['draft', 400, 420]]) {
    const run = soloRun(queue);
    assert.equal(run.status, 'active');
    assert.equal(readMatch(run, soloDto(run, queueId)).kind, 'team');
    assert.equal(readMatch(run, soloDto(run, other)).kind, 'skip');
    assert.equal(readMatch(run, soloDto(run, 440)).kind, 'skip');
  }
  assert.throws(() => createRun({ name: 'x', region: 'euw1', players: [{ puuid: 'p0', riotId: 'J0#EUW' }] }, 0), /5 comptes/);
});

test('solo : le bonus compare le joueur à ses coéquipiers', async () => {
  // 30 s'il est le meilleur, 15 s'il est le moins bon, 20 sans bonus.
  for (const [bonus, kills, expected] of [[true, 20, 30], [true, 0, 15], [false, 20, 20]]) {
    const run = soloRun('ranked', bonus);
    const dto = soloDto(run, 420, kills);
    let asked;
    const riot = { getMatchIds: async (_r, _p, _s, queueId) => { asked = queueId; return [dto.metadata.matchId]; }, getMatch: async () => dto };
    await syncRun(run, riot, () => 4000);
    assert.equal(asked, 420);
    assert.equal(run.wins, 1);
    assert.equal(run.players[0].wallet, expected);
  }
});

test('duo : les deux doivent jouer ensemble, et sont comparés à toute l’équipe', async () => {
  const players = [0, 1].map((i) => ({ puuid: `p${i}`, riotId: `J${i}#EUW` }));
  const run = createRun({ name: 'duo', region: 'euw1', players, queue: 'draft', bonus: true }, 0);
  for (let i = 0; i < 2; i++) for (let s = 0; s < 3; s++) pickStarter(run, i, spinRoulette(run, i, ids)[0], 1000);
  assert.equal(run.status, 'active');

  const dto = soloDto(run, 400, 20);
  Object.assign(dto.info.participants[1], { puuid: 'p1', championId: aliveChampions(run.players[1])[0].id, kills: 0, assists: 0, totalDamageDealtToChampions: 0 });
  assert.equal(readMatch(run, dto).kind, 'team');
  // Sans le partenaire, la partie ne compte pas.
  const alone = structuredClone(dto);
  alone.info.participants[1].puuid = 'inconnu';
  assert.equal(readMatch(run, alone).kind, 'partial');

  const riot = { getMatchIds: async () => [dto.metadata.matchId], getMatch: async () => dto };
  await syncRun(run, riot, () => 4000);
  assert.deepEqual(run.players.map((p) => p.wallet), [30, 15]);
  assert.throws(() => createRun({ name: 'x', region: 'euw1', players, queue: 'flex' }, 0), /5 comptes/);
});

test('dernière boutique : achats puis confirmation de tous avant le Conseil', () => {
  const run = draftedRun();
  for (let n = 0; n < 8; n++) applyMatch(run, match(run, true, n));
  assert.throws(() => confirmShop(run, 0), /lootbox/); // les lootbox offertes d'abord
  run.players.forEach((p) => { p.freeBoxes = []; });
  // Tant que tout le monde n'a pas confirmé, ni victoire ni défaite ne comptent.
  assert.equal(applyMatch(run, match(run, true, 8)), null);
  assert.equal(applyMatch(run, match(run, false, 9)), null);
  assert.equal(run.wins, 8);
  openBox(run, 0, ids);
  assert.throws(() => confirmShop(run, 0), /lootbox/);
  pickFromBox(run, 0, run.players[0].boxOffer[0]);
  confirmShop(run, 0, 2500);
  assert.throws(() => openBox(run, 0, ids), /déjà confirmé/);
  for (let i = 1; i < 5; i++) confirmShop(run, i, 2500);
  assert.equal(run.leagueAt, 2500);
  assert.throws(() => openBox(run, 1, ids), /fermée/);
  assert.throws(() => buyChampion(run, 1, 1, ids), /fermée/);
  assert.equal(applyMatch(run, { ...match(run, true, 10), start: 2400 }), null); // lancée avant la fin des achats
  assert.equal(applyMatch(run, match(run, true, 600)).result, 'win');
  // Boutique fermée : un joueur sans champion met fin à la run, même riche.
  run.players[2].champions.slice(1).forEach((c) => { c.diedAt = 2600; });
  run.players[2].wallet = 500;
  applyMatch(run, match(run, false, 700));
  assert.equal(run.status, 'lost');
});

test('dernière boutique : une run déjà engagée contre le Conseil n’y repasse pas', () => {
  const run = draftedRun();
  run.wins = 9;
  delete run.leagueAt;
  assert.equal(migrateRun(run).leagueAt, run.activeAt);
});
