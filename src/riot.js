// Client de l'API Riot, avec limitation de débit pour les clés dev / personnelles.
/** Files de jeu au sens de match-v5 : Flex classée, solo/duo classée, draft normale. */
export const QUEUE_IDS = { flex: 440, ranked: 420, draft: 400 };

export const REGIONS = {
  euw1: { label: 'EUW', account: 'europe', match: 'europe' },
  eun1: { label: 'EUNE', account: 'europe', match: 'europe' },
  tr1: { label: 'TR', account: 'europe', match: 'europe' },
  na1: { label: 'NA', account: 'americas', match: 'americas' },
  br1: { label: 'BR', account: 'americas', match: 'americas' },
  kr: { label: 'KR', account: 'asia', match: 'asia' },
  oc1: { label: 'OCE', account: 'asia', match: 'sea' },
};

export class RiotError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIMITS = [{ max: 18, ms: 1_000 }, { max: 95, ms: 120_000 }];

export class RiotClient {
  #key;
  #calls = [];
  #queue = Promise.resolve();
  #matches = new Map();

  constructor(key) {
    this.#key = key;
  }

  #slot() {
    this.#queue = this.#queue.then(async () => {
      for (;;) {
        const now = Date.now();
        this.#calls = this.#calls.filter((t) => now - t < 120_000);
        const wait = Math.max(0, ...LIMITS.map(({ max, ms }) => {
          const recent = this.#calls.filter((t) => now - t < ms);
          return recent.length < max ? 0 : recent[recent.length - max] + ms - now;
        }));
        if (!wait) break;
        await sleep(wait);
      }
      this.#calls.push(Date.now());
    });
    return this.#queue;
  }

  async #get(host, path, attempt = 0) {
    await this.#slot();
    const res = await fetch(`https://${host}.api.riotgames.com${path}`, {
      headers: { 'X-Riot-Token': this.#key },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return res.json();
    if (res.status === 429 && attempt < 2) {
      await sleep((Number(res.headers.get('retry-after')) || 5) * 1000);
      return this.#get(host, path, attempt + 1);
    }
    if (res.status === 401 || res.status === 403) {
      throw new RiotError('Clé API Riot refusée ou expirée (vérifie API_RIOT dans .env).', res.status);
    }
    if (res.status === 404) throw new RiotError('Introuvable chez Riot.', 404);
    throw new RiotError(`Erreur de l’API Riot (${res.status}).`, res.status);
  }

  async getAccount(region, gameName, tagLine) {
    try {
      return await this.#get(
        REGIONS[region].account,
        `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`,
      );
    } catch (e) {
      if (e.status === 404) throw new RiotError(`Compte introuvable : ${gameName}#${tagLine}`, 404);
      throw e;
    }
  }

  async getFlexEntry(region, puuid) {
    const entries = await this.#get(region, `/lol/league/v4/entries/by-puuid/${puuid}`);
    return entries.find((e) => e.queueType === 'RANKED_FLEX_SR') ?? null;
  }

  getMatchIds(region, puuid, sinceMs, queueId = QUEUE_IDS.flex) {
    const start = Math.floor(sinceMs / 1000);
    return this.#get(
      REGIONS[region].match,
      `/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=${queueId}&startTime=${start}&count=100`,
    );
  }

  /** La partie minute par minute : or, expérience, dégâts et éliminations. */
  getTimeline(region, id) {
    return this.#get(REGIONS[region].match, `/lol/match/v5/matches/${encodeURIComponent(id)}/timeline`);
  }

  async getMatch(region, id) {
    if (!this.#matches.has(id)) {
      const match = await this.#get(REGIONS[region].match, `/lol/match/v5/matches/${encodeURIComponent(id)}`);
      this.#matches.set(id, match);
      if (this.#matches.size > 200) this.#matches.delete(this.#matches.keys().next().value);
    }
    return this.#matches.get(id);
  }
}
