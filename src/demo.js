// Faux client Riot pour essayer le site sans clé ni parties réelles (npm run demo).
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { accountsOf, aliveChampions } from './game.js';
import { FLEX_QUEUE_ID } from './riot.js';

export class DemoRiot {
  #matches = new Map();

  async getAccount(_region, gameName, tagLine) {
    const puuid = 'demo-' + createHash('sha1').update(`${gameName}#${tagLine}`.toLowerCase()).digest('hex');
    return { puuid, gameName, tagLine };
  }

  async getMatchIds(_region, puuid) {
    return [...this.#matches.values()]
      .filter((m) => m.info.participants.some((p) => p.puuid === puuid))
      .map((m) => m.metadata.matchId);
  }

  async getMatch(_region, id) {
    return this.#matches.get(id);
  }

  async simulate(run, win) {
    const id = `DEMO_${randomUUID()}`;
    const participants = [];
    for (const player of run.players) {
      const alive = aliveChampions(player);
      const champion = alive.length ? alive[randomInt(alive.length)].id : 1;
      // Un compte au hasard parmi ceux de la place, pour essayer les comptes multiples.
      const linked = accountsOf(player).filter((a) => !a.until);
      const account = linked[randomInt(linked.length)];
      // Des statistiques au hasard, pour essayer le bonus de performance.
      const stats = { kills: randomInt(15), deaths: randomInt(12), assists: randomInt(20), totalDamageDealtToChampions: randomInt(5000, 40000) };
      participants.push({ ...stats, puuid: account.puuid, teamId: 100, championId: champion, teamPosition: run.roles?.list[participants.length] ?? '', win, gameEndedInEarlySurrender: false });
    }
    const now = Date.now();
    this.#matches.set(id, {
      metadata: { matchId: id },
      info: { queueId: FLEX_QUEUE_ID, gameStartTimestamp: now, gameEndTimestamp: now + 1, gameDuration: 1800, participants },
    });
  }
}
