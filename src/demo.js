// Faux client Riot pour essayer le site sans clé ni parties réelles (npm run demo).
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { accountsOf, aliveChampions } from './game.js';
import { FLEX_QUEUE_ID } from './riot.js';

export class DemoRiot {
  #entries = new Map();
  #matches = new Map();

  async getAccount(_region, gameName, tagLine) {
    const puuid = 'demo-' + createHash('sha1').update(`${gameName}#${tagLine}`.toLowerCase()).digest('hex');
    return { puuid, gameName, tagLine };
  }

  async getFlexEntry(_region, puuid) {
    if (!this.#entries.has(puuid)) {
      this.#entries.set(puuid, { tier: 'GOLD', rank: 'IV', leaguePoints: 40, wins: 10, losses: 10 });
    }
    return { ...this.#entries.get(puuid) };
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
      await this.getFlexEntry(run.region, account.puuid);
      const entry = this.#entries.get(account.puuid);
      // Le classement fictif suit celui de la run, même après un redémarrage.
      entry.losses += Math.max(0, (account.snapshot?.games ?? 0) - entry.wins - entry.losses);
      const lp = randomInt(18, 31);
      if (win) { entry.wins += 1; entry.leaguePoints += lp; }
      else { entry.losses += 1; entry.leaguePoints -= lp; }
      if (entry.leaguePoints >= 100) { entry.leaguePoints -= 100; entry.rank = { IV: 'III', III: 'II', II: 'I', I: 'I' }[entry.rank]; }
      entry.leaguePoints = Math.max(0, entry.leaguePoints);
      participants.push({ puuid: account.puuid, teamId: 100, championId: champion, teamPosition: run.roles?.list[participants.length] ?? '', win, gameEndedInEarlySurrender: false });
    }
    const now = Date.now();
    this.#matches.set(id, {
      metadata: { matchId: id },
      info: { queueId: FLEX_QUEUE_ID, gameStartTimestamp: now, gameEndTimestamp: now + 1, gameDuration: 1800, participants },
    });
  }
}
