// Accès à la base PostgreSQL. Rien n'est gardé en mémoire : chaque requête relit la base.
import { migrateRun } from './game.js';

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
  riot: row.riotPuuid ? { puuid: row.riotPuuid, riotId: row.riotId, region: row.riotRegion } : null,
};

const toEntry = (row) => row && {
  run: migrateRun(row.data),
  version: row.version,
  sync: row.checkedAt ? { checkedAt: row.checkedAt.getTime(), error: row.syncError, backup: row.syncBackup } : null,
};

export const riotColumns = (riot) => ({
  riotPuuid: riot?.puuid ?? null,
  riotId: riot?.riotId ?? null,
  riotRegion: riot?.region ?? null,
});

/** Violation d'une contrainte d'unicité. */
const isDuplicate = (e) => e.code === 'P2002';

export class Db {
  constructor(prisma) {
    this.prisma = prisma;
  }

  // ---------- Comptes ----------

  async findUserByName(name) {
    return toUser(await this.prisma.user.findUnique({ where: { usernameKey: name.toLowerCase() } }));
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

  /** Renvoie false si le compte Riot est déjà associé à quelqu'un d'autre. */
  async setRiot(userId, riot) {
    try {
      await this.prisma.user.update({ where: { id: userId }, data: riotColumns(riot) });
      return true;
    } catch (e) {
      if (isDuplicate(e)) return false;
      throw e;
    }
  }

  async addSession(userId, hash, expires, keep) {
    await this.prisma.session.create({ data: { hash, userId, expires: new Date(expires) } });
    const old = await this.prisma.session.findMany({ where: { userId }, orderBy: { expires: 'desc' }, skip: keep });
    await this.prisma.session.deleteMany({
      where: { OR: [{ hash: { in: old.map((s) => s.hash) } }, { userId, expires: { lte: new Date() } }] },
    });
  }

  async findUserBySession(hash, now) {
    const session = await this.prisma.session.findUnique({ where: { hash }, include: { user: true } });
    return session && session.expires.getTime() > now ? toUser(session.user) : null;
  }

  async removeSession(userId, hash) {
    await this.prisma.session.deleteMany({ where: { userId, hash } });
  }

  async registeredPuuids(puuids) {
    const rows = await this.prisma.user.findMany({ where: { riotPuuid: { in: puuids } }, select: { riotPuuid: true } });
    return new Set(rows.map((r) => r.riotPuuid));
  }

  async riotIdOf(puuid) {
    const user = await this.prisma.user.findUnique({ where: { riotPuuid: puuid } });
    return user?.riotId ?? (await this.prisma.runPlayer.findFirst({ where: { puuid } }))?.riotId;
  }

  async puuidOf(riotId) {
    const same = { equals: riotId, mode: 'insensitive' };
    const user = await this.prisma.user.findFirst({ where: { riotId: same } });
    return user?.riotPuuid ?? (await this.prisma.runPlayer.findFirst({ where: { riotId: same } }))?.puuid;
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
    const rows = await this.prisma.user.findMany({ orderBy: { usernameKey: 'asc' } });
    const players = await this.prisma.runPlayer.findMany({ where: { puuid: { in: rows.flatMap((r) => r.riotPuuid ?? []) } } });
    return rows.map((r) => ({ ...toUser(r), runs: players.filter((p) => p.puuid === r.riotPuuid).length }));
  }

  async findUserById(id) {
    return toUser(await this.prisma.user.findUnique({ where: { id } }));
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
        players: { create: run.players.map((p, seat) => ({ seat, puuid: p.puuid, riotId: p.riotId })) },
      },
    });
  }

  async getRun(id) {
    return toEntry(await this.prisma.run.findUnique({ where: { id } }));
  }

  async listRuns(puuid) {
    const rows = await this.prisma.run.findMany({ where: { players: { some: { puuid } } }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => toEntry(r).run);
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
