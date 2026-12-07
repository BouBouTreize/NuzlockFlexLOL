import test from 'node:test';
import assert from 'node:assert/strict';
import { canManage, seatOf, viewFor } from '../src/access.js';
import { findSession, login, openSession, register } from '../src/auth.js';
import { availableChampions, ARENA_REGIONS, migrateRun, aliveChampions, applyMatch, buildStages, buyChampion, buyRegionBox, championPool, chooseRole, setAlternates, createRun, openBox, pickFromBox, pickStarter, spinRoulette } from '../src/game.js';
import { settle, toSnapshot } from '../src/lp.js';
import { LP_TIMEOUT, syncRun } from '../src/sync.js';

const ids = Array.from({ length: 60 }, (_, i) => i + 1);

function newRun() {
  return createRun({
    name: 't',
    region: 'euw1',
    players: [0, 1, 2, 3, 4].map((i) => ({ puuid: `p${i}`, riotId: `J${i}#EUW`, snapshot: { total: 1000, games: 10 } })),
  }, 0);
}

function draftedRun() {
  const run = newRun();
  for (let i = 0; i < 5; i++) {
    for (let s = 0; s < 3; s++) pickStarter(run, i, spinRoulette(run, i, ids)[0], 1000);
  }
  return run;
}

const gains = Array(5).fill({ lp: 25, estimated: false });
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
  applyMatch(run, match(run, true, 1), gains);
  applyMatch(run, match(run, true, 2), gains);
  assert.equal(run.wins, 2);
  assert.equal(run.players[0].wallet, 50);
  run.players[0].freeBoxes = []; // on teste ici la lootbox payante
  const offer = openBox(run, 0, ids);
  assert.equal(offer.length, 3);
  assert.deepEqual(openBox(run, 0, ids), offer); // ni relance ni double paiement
  assert.equal(run.players[0].wallet, 0);
  assert.throws(() => pickFromBox(run, 0, 999));
  pickFromBox(run, 0, offer[1]);
  assert.equal(run.players[0].champions.length, 4);
  assert.throws(() => openBox(run, 0, ids));
});

test('trois défaites sans monnaie terminent la run', () => {
  const run = draftedRun();
  for (let n = 0; n < 3; n++) applyMatch(run, match(run, false, n), gains);
  assert.equal(run.status, 'lost');
  assert.equal(aliveChampions(run.players[0]).length, 0);
});

test('une victoire avec un champion non autorisé ne compte pas', () => {
  const run = draftedRun();
  const m = match(run, true);
  m.picks[2] = 999;
  assert.equal(applyMatch(run, m, gains).result, 'invalid');
  assert.equal(run.wins, 0);
  assert.equal(run.players[0].wallet, 0);
});

test('défaite : seuls les champions joués meurent, même non autorisés', () => {
  const run = draftedRun();
  const m = match(run, false);
  m.picks[2] = 999;
  applyMatch(run, m, gains);
  assert.equal(aliveChampions(run.players[2]).length, 3);
  assert.ok(run.players[2].champions.find((c) => c.id === 999).diedAt);
  assert.equal(aliveChampions(run.players[0]).length, 2);
  assert.ok(run.players[0].champions.find((c) => c.id === m.picks[0]).diedAt);
});

test('13 victoires remportent la Ligue', () => {
  const run = draftedRun();
  for (let n = 0; n < 13; n++) applyMatch(run, match(run, true, n), gains);
  assert.equal(run.status, 'won');
});

test('les LP restent justes à travers une promotion', () => {
  const entry = (tier, rank, leaguePoints, wins) => toSnapshot({ tier, rank, leaguePoints, wins, losses: 0 });
  assert.deepEqual(settle(entry('GOLD', 'I', 90, 1), entry('PLATINUM', 'IV', 15, 2), true).lp, 25);
  assert.equal(settle(null, entry('GOLD', 'I', 10, 5), true).estimated, true);
});

test('synchro : attend les LP, applique une seule fois, ignore les parties incomplètes', async () => {
  const run = draftedRun();
  let games = 10;
  const dto = (id, count) => ({
    metadata: { matchId: id },
    info: {
      queueId: 440, gameStartTimestamp: 5000, gameEndTimestamp: 6000, gameDuration: 1800,
      participants: run.players.slice(0, count).map((p) => ({ puuid: p.puuid, teamId: 100, championId: p.champions[0].id, win: true })),
    },
  });
  let matches = { full: dto('full', 5) };
  const riot = {
    getMatchIds: async () => Object.keys(matches),
    getMatch: async (_r, id) => matches[id],
    getFlexEntry: async () => ({ tier: 'GOLD', rank: 'II', leaguePoints: games > 10 ? 22 : 0, wins: games, losses: 0 }),
  };
  run.players.forEach((p) => { p.snapshot = toSnapshot({ tier: 'GOLD', rank: 'II', leaguePoints: 0, wins: 10, losses: 0 }); });

  await syncRun(run, riot, () => 10_000);
  assert.equal(run.wins, 0);
  assert.equal(run.pending.win, true);

  games = 11;
  await syncRun(run, riot, () => 20_000);
  await syncRun(run, riot, () => 30_000);
  assert.equal(run.wins, 1);
  assert.equal(run.players[0].wallet, 22);

  matches = { duo: dto('duo', 2) };
  await syncRun(run, riot, () => 40_000);
  await syncRun(run, riot, () => 40_000 + LP_TIMEOUT);
  assert.equal(run.wins, 1);
  assert.ok(run.processed.includes('duo'));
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
  run.players[0].wallet = 124;
  assert.throws(() => buyChampion(run, 0, free, ids));
  run.players[0].wallet = 125;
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
    applyMatch(run, match(run, false, n), gains);
  }
  assert.equal(run.status, 'active');
});

test('fin d’arène : une lootbox gratuite par joueur, utilisée avant les LP', () => {
  const drafted = draftedRun();
  drafted.stages = buildStages(2);
  applyMatch(drafted, match(drafted, true, 1), gains);
  assert.equal(drafted.players[0].freeBoxes.length, 0);
  applyMatch(drafted, match(drafted, true, 2), gains);
  assert.ok(drafted.players.every((p) => p.freeBoxes[0] === drafted.stages[0].region));
  openBox(drafted, 0, ids);
  assert.equal(drafted.players[0].freeBoxes.length, 0);
  assert.equal(drafted.players[0].wallet, 50);
});

test('pas de lootbox gratuite pendant la Ligue', () => {
  const run = draftedRun();
  for (let n = 0; n < 13; n++) applyMatch(run, match(run, true, n), gains);
  assert.deepEqual(run.players[0].freeBoxes, run.stages.slice(0, 8).map((s) => s.region));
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

test('ordre des arènes aléatoire, Ligue fixe, anciennes runs inchangées', () => {
  const orders = new Set();
  for (let i = 0; i < 20; i++) {
    const stages = buildStages(1);
    assert.deepEqual(stages.slice(0, 8).map((s) => s.region).sort(), [...ARENA_REGIONS].sort());
    assert.equal(stages.at(-1).name, 'Maître de la Ligue');
    orders.add(stages.map((s) => s.name).join());
  }
  assert.ok(orders.size > 1);
  const old = newRun();
  old.stages = buildStages(1, () => 0);
  old.stages.forEach((s) => { delete s.region; });
  assert.deepEqual(migrateRun(old).stages.slice(0, 8).map((s) => s.region), ARENA_REGIONS);
});

test('mode difficile : rôles tirés, vérifiés puis retirés', () => {
  const players = [0, 1, 2, 3, 4].map((i) => ({ puuid: `p${i}`, riotId: `J${i}#EUW` }));
  const run = createRun({ name: 'dur', region: 'euw1', players, winsPerArena: 5, mode: 'hard' }, 0);
  const all = Array.from({ length: 100 }, (_, i) => i + 1);
  for (let s = 0; s < 3; s++) for (let p = 0; p < 5; p++) pickStarter(run, p, spinRoulette(run, p, all)[0], 1000);
  assert.equal(new Set(run.roles.list).size, 5);
  const gains = Array(5).fill({ lp: 20, estimated: false });
  const game = (id, start, positions) => ({ id, start, end: start + 100, win: true, positions, picks: run.players.map((p) => p.champions[0].id) });

  assert.equal(applyMatch(run, game('ok', 2000, [...run.roles.list]), gains, 3000).result, 'win');
  assert.equal(run.roles.at, 3000);
  const swapped = [...run.roles.list];
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  const bad = applyMatch(run, game('inverse', 4000, swapped), gains, 5000);
  assert.equal(bad.result, 'invalid');
  assert.deepEqual(bad.players.map((p) => p.wrongRole), [true, true, false, false, false]);
  const early = applyMatch(run, game('hative', 4500, [...run.roles.list]), gains, 6000);
  assert.equal(early.result, 'invalid');
  assert.equal(early.early, true);
  assert.equal(applyMatch(run, game('sans-poste', 7000, ['', '', '', '', '']), gains, 8000).result, 'win');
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
  player.wallet = 74;
  assert.throws(() => buyRegionBox(run, 0, 'void', all, regions), /75 LP/);
  player.wallet = 200;
  assert.throws(() => buyRegionBox(run, 0, 'nulle-part', all, regions), /Plus aucun/);
  assert.equal(player.wallet, 200);
  assert.deepEqual([...buyRegionBox(run, 0, 'void', all, regions)].sort((a, b) => a - b), [99, 100]);
  assert.equal(player.wallet, 125);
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
  const [added] = setAlternates(run, 0, [{ puuid: 'smurf', riotId: 'Smurf#EUW' }], 5000);
  added.snapshot = { total: 500, games: 3 };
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
  const riot = {
    getMatchIds: async () => Object.keys(matches),
    getMatch: async (_r, id) => matches[id],
    getFlexEntry: async (_r, puuid) => (puuid === 'smurf'
      ? { tier: 'IRON', rank: 'III', leaguePoints: 25, wins: 4, losses: 0 }
      : { tier: 'GOLD', rank: 'IV', leaguePoints: 40, wins: 11, losses: 0 }),
  };
  await syncRun(run, riot, () => 10_000 + LP_TIMEOUT);
  await syncRun(run, riot, () => 10_000 + 2 * LP_TIMEOUT);
  assert.equal(run.history.length, 1);
  assert.equal(run.history[0].matchId, 'apres');
  assert.equal(run.history[0].players[0].riotId, 'Smurf#EUW');
  assert.equal(run.players[0].alts[0].snapshot.games, 4);
  // Dissocié : plus d'accès, mais le compte reste daté pour les parties déjà jouées.
  setAlternates(run, 0, [], 20_000);
  assert.equal(seatOf(run, { riots: [{ puuid: 'smurf' }] }), -1);
  assert.equal(run.players[0].alts[0].until, 20_000);
});
