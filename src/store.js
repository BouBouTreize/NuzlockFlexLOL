// Accès à la base PostgreSQL. Rien n'est gardé en mémoire : chaque requête relit la base.
import { migrateRun } from './game.js';

export const MAX_RIOT_ACCOUNTS = 3;
const ATTEMPTS = 5;
const SYNC_LEASE_MS = 120_000;

export class ConflictError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

const toUser = (row) => row && {
  id: row.id,
  username: row.username,
  salt: row.salt,
  hash: row.hash,
  admin: row.isAdmin,
  riots: (row.accounts ?? []).map(({ puuid, riotId, region }) => ({ puuid, riotId, region })),
};

const toEntry = (row) => row && {
  run: migrateRun(row.data),
  version: row.version,
  sync: row.checkedAt ? { checkedAt: row.checkedAt.getTime(), error: row.syncError, backup: row.syncBackup } : null,
};

const WITH_ACCOUNTS = { accounts: { orderBy: [{ createdAt: 'asc' }, { puuid: 'asc' }] } };
const altPuuids = (player) => (player.alts ?? []).map((a) => a.puuid);
const seatsWith = (puuids) => ({ OR: [{ puuid: { in: puuids } }, { altPuuids: { hasSome: puuids } }] });

/** Violation d'une contrainte d'unicité. */
const isDuplicate = (e) => e.code === 'P2002';

export class Db {
  constructor(prisma) {
    this.prisma = prisma;
  }

  // ---------- Comptes ----------

  async findUserByName(name) {
    return toUser(await this.prisma.user.findUnique({ where: { usernameKey: name.toLowerCase() }, include: WITH_ACCOUNTS }));
  }

  /** Renvoie false si l'identifiant est déjà pris. */
  async createUser({ id, username, salt, hash }) {
    try {
      await this.prisma.user.create({ data: { id, username, usernameKey: username.toLowerCase(), salt, hash } });
      return true;
    } catch (e) {
      if (isDuplicate(e)) return false;
      throw e;
    }
  }

  /** Ajoute un compte Riot. Renvoie 'ok', 'taken' (déjà associé) ou 'full' (maximum atteint). */
  async addRiot(userId, { puuid, riotId, region }) {
    try {
      // Isolation stricte : deux ajouts simultanés ne peuvent pas dépasser le maximum.
      return await this.prisma.$transaction(async (tx) => {
        if (await tx.riotAccount.count({ where: { userId } }) >= MAX_RIOT_ACCOUNTS) return 'full';
        await tx.riotAccount.create({ data: { puuid, userId, riotId, region } });
        return 'ok';
      }, { isolationLevel: 'Serializable' });
    } catch (e) {
      if (isDuplicate(e)) return 'taken';
      if (e.code === 'P2034') throw new ConflictError('Ton compte vient d’être modifié, réessaie.');
      throw e;
    }
  }

  async removeRiot(userId, puuid) {
    await this.prisma.riotAccount.deleteMany({ where: { userId, puuid } });
  }

    async addSession(userId, hash, expires, keep) {
    await this.prisma.session.create({ data: { hash, userId, expires: new Date(expires) } });
    const old = await this.prisma.session.findMany({ where: { userId }, orderBy: { expires: 'desc' }, skip: keep });
    await this.prisma.session.deleteMany({
      where: { OR: [{ hash: { in: old.map((s) => s.hash) } }, { userId, expires: { lte: new Date() } }] },
    });
  }

  async findUserBySession(hash, now) {
    const session = await this.prisma.session.findUnique({ where: { hash }, include: { user: { include: WITH_ACCOUNTS } } });
    return session && session.expires.getTime() > now ? toUser(session.user) : null;
  }

  async removeSession(userId, hash) {
    await this.prisma.session.deleteMany({ where: { userId, hash } });
  }

  async registeredPuuids(puuids) {
    const rows = await this.prisma.riotAccount.findMany({ where: { puuid: { in: puuids } }, select: { puuid: true } });
    return new Set(rows.map((r) => r.puuid));
  }

  /** Le propriétaire d'un compte Riot, avec tous ses comptes. */
  async findUserByPuuid(puuid) {
    const account = await this.prisma.riotAccount.findUnique({ where: { puuid }, include: { user: { include: WITH_ACCOUNTS } } });
    return account ? toUser(account.user) : null;
  }

  async riotIdOf(puuid) {
    const account = await this.prisma.riotAccount.findUnique({ where: { puuid } });
    if (account) return account.riotId;
    const seat = await this.prisma.runPlayer.findFirst({ where: seatsWith([puuid]), include: { run: true } });
    if (!seat || seat.puuid === puuid) return seat?.riotId;
    return seat.run.data.players[seat.seat].alts?.find((a) => a.puuid === puuid)?.riotId;
  }

  async puuidOf(riotId) {
    const same = { equals: riotId, mode: 'insensitive' };
    const account = await this.prisma.riotAccount.findFirst({ where: { riotId: same } });
    return account?.puuid ?? (await this.prisma.runPlayer.findFirst({ where: { riotId: same } }))?.puuid;
  }

  /** Compteur atomique, partagé entre toutes les instances. Renvoie le nombre d'essais dans la fenêtre. */
  async hit(key, windowMs, now = Date.now()) {
    const [at, reset] = [new Date(now), new Date(now + windowMs)];
    // Les dates sont stockées en UTC sans fuseau.
    const [row] = await this.prisma.$queryRaw`
      INSERT INTO "RateLimit" AS r ("key", "count", "resetAt")
      VALUES (${key}, 1, ${reset}::timestamptz AT TIME ZONE 'UTC')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN r."resetAt" <= ${at}::timestamptz AT TIME ZONE 'UTC' THEN 1 ELSE r."count" + 1 END,
        "resetAt" = CASE WHEN r."resetAt" <= ${at}::timestamptz AT TIME ZONE 'UTC' THEN EXCLUDED."resetAt" ELSE r."resetAt" END
      RETURNING "count"`;
    return row.count;
  }

  // ---------- Administration ----------

  async listUsers() {
    const rows = await this.prisma.user.findMany({ orderBy: { usernameKey: 'asc' }, include: WITH_ACCOUNTS });
    const seats = await this.prisma.runPlayer.findMany({ where: seatsWith(rows.flatMap((r) => r.accounts.map((a) => a.puuid))) });
    return rows.map((r) => {
      const mine = new Set(r.accounts.map((a) => a.puuid));
      const runs = new Set(seats.filter((s) => [s.puuid, ...(s.altPuuids ?? [])].some((id) => mine.has(id))).map((s) => s.runId));
      return { ...toUser(r), runs: runs.size };
    });
  }

  async findUserById(id) {
    return toUser(await this.prisma.user.findUnique({ where: { id }, include: WITH_ACCOUNTS }));
  }

  /** Les runs restent ; celles que ce compte avait créées deviennent gérables par tous leurs joueurs. */
  async deleteUser(id) {
    const owned = await this.prisma.run.findMany({ where: { data: { path: ['ownerId'], equals: id } }, select: { id: true } });
    for (const run of owned) await this.updateRun(run.id, (state) => { delete state.ownerId; });
    await this.prisma.user.delete({ where: { id } }); // les sessions partent avec lui
  }

  // ---------- Runs ----------

  async createRun(run) {
    await this.prisma.run.create({
      data: {
        id: run.id,
        status: run.status,
        createdAt: new Date(run.createdAt),
        data: run,
        players: { create: run.players.map((p, seat) => ({ seat, puuid: p.puuid, riotId: p.riotId, altPuuids: altPuuids(p) })) },
      },
    });
  }

  async getRun(id) {
    return toEntry(await this.prisma.run.findUnique({ where: { id } }));
  }

  /** Les runs où l'un de ces comptes Riot a une place. */
  async listRuns(puuids) {
    const rows = await this.prisma.run.findMany({ where: { players: { some: seatsWith(puuids) } }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => toEntry(r).run);
  }

  /** Recopie les comptes des places dans RunPlayer, pour retrouver les runs. */
  async indexAccounts(id) {
    const { run } = await this.getRun(id);
    await this.prisma.$transaction(run.players.map((p, seat) => this.prisma.runPlayer.update({
      where: { runId_seat: { runId: id, seat } }, data: { puuid: p.puuid, riotId: p.riotId, altPuuids: altPuuids(p) },
    })));
  }

  /** Écrit la run si personne ne l'a modifiée depuis sa lecture. */
  async #write(run, version) {
    const { count } = await this.prisma.run.updateMany({
      where: { id: run.id, version },
      data: { data: run, status: run.status, version: version + 1 },
    });
    return count === 1;
  }

  /** Relit, modifie et enregistre une run ; recommence si une autre requête a écrit entre-temps. */
  async updateRun(id, change) {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const { run, version } = await this.getRun(id);
      const result = await change(run);
      if (await this.#write(run, version)) return result;
    }
    throw new ConflictError('La run vient d’être modifiée, réessaie.');
  }

  /**
   * Synchronise une run active si elle n'a pas été vérifiée depuis minAge et qu'aucune synchro n'est en cours.
   * work(run) modifie la run et renvoie { changed, error, backup }.
   */
  async syncRun(id, minAge, work) {
    const now = Date.now();
    const { count } = await this.prisma.run.updateMany({
      where: {
        id,
        status: 'active',
        AND: [
          { OR: [{ syncingUntil: null }, { syncingUntil: { lt: new Date(now) } }] },
          { OR: [{ checkedAt: null }, { checkedAt: { lte: new Date(now - minAge) } }] },
        ],
      },
      data: { syncingUntil: new Date(now + SYNC_LEASE_MS) },
    });
    if (!count) return;
    let outcome;
    try {
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const { run, version } = await this.getRun(id);
        outcome = await work(run);
        // Si un joueur a agi pendant les appels à Riot, la synchro est rejouée sur la nouvelle version.
        if (!outcome.changed || await this.#write(run, version)) break;
      }
    } finally {
      await this.prisma.run.update({
        where: { id },
        data: {
          syncingUntil: null,
          ...(outcome && { checkedAt: new Date(), syncError: outcome.error, syncBackup: outcome.backup }),
        },
      });
    }
  }

  /** Runs en cours, les moins récemment vérifiées d'abord. */
  async activeRunIds() {
    const rows = await this.prisma.run.findMany({
      where: { status: 'active' },
      orderBy: { checkedAt: { sort: 'asc', nulls: 'first' } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
