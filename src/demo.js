// Faux client Riot pour essayer le site sans clé ni parties réelles (npm run demo).
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { accountsOf, aliveChampions } from './game.js';
import { QUEUE_IDS } from './riot.js';

/** Des statistiques au hasard, pour essayer le bonus de performance. */
const randomStats = () => ({ kills: randomInt(15), deaths: randomInt(12), assists: randomInt(20), totalDamageDealtToChampions: randomInt(5000, 40000) });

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
      participants.push({ ...randomStats(), puuid: account.puuid, teamId: 100, championId: champion, teamPosition: run.roles?.list[participants.length] ?? '', win, gameEndedInEarlySurrender: false });
    }
    // En solo et en duo, des inconnus complètent l'équipe.
    while (participants.length < 5) {
      participants.push({ ...randomStats(), puuid: `demo-mate-${participants.length}`, teamId: 100, championId: 1, teamPosition: '', win, gameEndedInEarlySurrender: false });
    }
    const now = Date.now();
    this.#matches.set(id, {
      metadata: { matchId: id },
      info: { queueId: QUEUE_IDS[run.settings.queue ?? 'flex'], gameStartTimestamp: now, gameEndTimestamp: now + 1, gameDuration: 1800, participants },
    });
  }
}
