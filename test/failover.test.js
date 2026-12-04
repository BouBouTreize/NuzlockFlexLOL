import test from 'node:test';
import assert from 'node:assert/strict';
import { FailoverRiot, RETRY_PRIMARY_MS } from '../src/failover.js';
import { RiotError } from '../src/riot.js';

function setup(status) {
  const state = { status, calls: 0, time: 0 };
  const primary = {
    getFlexEntry: async () => { state.calls += 1; if (state.status) throw new RiotError('panne', state.status); return 'principal'; },
    getAccount: async () => { throw new RiotError('panne', state.status); },
    getMatch: async () => { throw new RiotError('panne', state.status); },
  };
  const backup = {
    getAccount: async (_r, name) => ({ puuid: `B-${name}` }),
    getFlexEntry: async (_r, puuid) => puuid,
    getMatch: async () => ({ metadata: { matchId: 'm' }, info: { participants: [{ puuid: 'B-Alex' }, { puuid: 'B-inconnu' }] } }),
  };
  const riot = new FailoverRiot(primary, backup, {
    riotIdOf: (p) => (p === 'A-Alex' ? 'Alex#EUW' : undefined),
    puuidOf: (id) => (id.toLowerCase() === 'alex#euw' ? 'A-Alex' : undefined),
    now: () => state.time,
  });
  return { riot, state };
}

test('clé refusée : bascule avec le PUUID traduit, puis retour à la principale', async () => {
  const { riot, state } = setup(403);
  assert.equal(await riot.getFlexEntry('euw1', 'A-Alex'), 'B-Alex');
  await riot.getFlexEntry('euw1', 'A-Alex');
  assert.equal(state.calls, 1); // la principale n'est pas réessayée aussitôt
  assert.equal(riot.usingBackup, true);
  state.status = 0;
  state.time = RETRY_PRIMARY_MS;
  assert.equal(await riot.getFlexEntry('euw1', 'A-Alex'), 'principal');
});

test('les parties lues avec la clé de secours reprennent les PUUID du site', async () => {
  const { riot } = setup(503);
  const match = await riot.getMatch('euw1', 'm', ['A-Alex']);
  assert.deepEqual(match.info.participants.map((p) => p.puuid), ['A-Alex', 'B-inconnu']);
});

test('pendant la bascule, seuls les Riot ID connus sont acceptés', async () => {
  const { riot } = setup(401);
  assert.equal((await riot.getAccount('euw1', 'alex', 'euw')).puuid, 'A-Alex');
  await assert.rejects(riot.getAccount('euw1', 'Nouveau', 'EUW'), /nouveau Riot ID/);
});

test('pas de bascule sur la limite de requêtes ni sur un joueur introuvable', async () => {
  for (const status of [429, 404]) {
    const { riot } = setup(status);
    await assert.rejects(riot.getFlexEntry('euw1', 'A-Alex'), /panne/);
    assert.equal(riot.usingBackup, false);
  }
});
