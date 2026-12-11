// Clé Riot de secours, utilisée quand la principale est refusée, expirée ou ne répond pas.
//
// Les PUUID sont propres à chaque application Riot : la clé de secours en voit d'autres.
// Le site ne garde que ceux de la clé principale et les traduit à la volée grâce au Riot ID.
import { RiotError } from './riot.js';

export const RETRY_PRIMARY_MS = 5 * 60_000;

/** Pas de bascule sur 429 : une seconde clé ne doit pas servir à contourner les limites de Riot. */
const isOutage = (e) => e.status === undefined || e.status === 401 || e.status === 403 || e.status >= 500;

export class FailoverRiot {
  #primary;
  #backup;
  #riotIdOf;
  #puuidOf;
  #now;
  #downUntil = 0;
  #toBackup = new Map();
  #toPrimary = new Map();

  /** riotIdOf et puuidOf cherchent dans les comptes et les runs déjà enregistrés (éventuellement en asynchrone). */
  constructor(primary, backup, { riotIdOf, puuidOf, now = Date.now }) {
    this.#primary = primary;
    this.#backup = backup;
    this.#riotIdOf = riotIdOf;
    this.#puuidOf = puuidOf;
    this.#now = now;
  }

  get usingBackup() {
    return this.#now() < this.#downUntil;
  }

  async #try(main, fallback) {
    if (!this.usingBackup) {
      try {
        return await main();
      } catch (e) {
        if (!isOutage(e)) throw e;
        console.warn(`Clé Riot principale indisponible (${e.message}) : bascule sur la clé de secours.`);
        this.#downUntil = this.#now() + RETRY_PRIMARY_MS;
      }
    }
    return fallback();
  }

  async #translate(region, puuid) {
    if (!this.#toBackup.has(puuid)) {
      const riotId = await this.#riotIdOf(puuid);
      if (!riotId) throw new RiotError('Joueur inconnu de la clé de secours.', 502);
      const account = await this.#backup.getAccount(region, ...riotId.split('#'));
      this.#toBackup.set(puuid, account.puuid);
      this.#toPrimary.set(account.puuid, puuid);
    }
    return this.#toBackup.get(puuid);
  }

  getAccount(region, gameName, tagLine) {
    return this.#try(
      () => this.#primary.getAccount(region, gameName, tagLine),
      async () => {
        // Un nouveau joueur ne peut pas être enregistré : son PUUID serait inutilisable ensuite.
        const known = await this.#puuidOf(`${gameName}#${tagLine}`);
        if (!known) {
          throw new RiotError('Clé Riot principale indisponible : impossible d’ajouter un nouveau Riot ID pour le moment.', 503);
        }
        const [name, tag] = (await this.#riotIdOf(known)).split('#');
        return { puuid: known, gameName: name, tagLine: tag };
      },
    );
  }

  getFlexEntry(region, puuid) {
    return this.#try(
      () => this.#primary.getFlexEntry(region, puuid),
      async () => this.#backup.getFlexEntry(region, await this.#translate(region, puuid)),
    );
  }

  getMatchIds(region, puuid, sinceMs, queueId) {
    return this.#try(
      () => this.#primary.getMatchIds(region, puuid, sinceMs, queueId),
      async () => this.#backup.getMatchIds(region, await this.#translate(region, puuid), sinceMs, queueId),
    );
  }

  /** La chronologie désigne les joueurs par leur numéro dans la partie : rien à traduire. */
  getTimeline(region, id) {
    return this.#try(
      () => this.#primary.getTimeline(region, id),
      () => this.#backup.getTimeline(region, id),
    );
  }

  /** playerPuuids : les joueurs à reconnaître dans la partie. */
  getMatch(region, id, playerPuuids = []) {
    return this.#try(
      () => this.#primary.getMatch(region, id),
      async () => {
        for (const puuid of playerPuuids) await this.#translate(region, puuid);
        const match = await this.#backup.getMatch(region, id);
        const participants = match.info.participants.map((p) => ({ ...p, puuid: this.#toPrimary.get(p.puuid) ?? p.puuid }));
        return { ...match, info: { ...match.info, participants } };
      },
    );
  }
}
