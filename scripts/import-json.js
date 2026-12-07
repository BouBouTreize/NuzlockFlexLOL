// Copie les anciens fichiers data/users.json et data/runs.json dans la base. Relançable sans doublons.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { migrateRun } from '../src/game.js';
import { Db } from '../src/store.js';

const root = fileURLToPath(new URL('..', import.meta.url));
try { process.loadEnvFile(join(root, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

function read(file) {
  try {
    return JSON.parse(readFileSync(join(process.env.DATA_DIR || join(root, 'data'), file), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

const prisma = new PrismaClient();
const db = new Db(prisma);
const added = { comptes: 0, runs: 0 };

for (const u of read('users.json')) {
  if (await prisma.user.findUnique({ where: { id: u.id } })) continue;
  await prisma.user.create({
    data: {
      id: u.id, username: u.username, usernameKey: u.username.toLowerCase(), salt: u.salt, hash: u.hash,
      ...(u.riot && { accounts: { create: [{ puuid: u.riot.puuid, riotId: u.riot.riotId, region: u.riot.region }] } }),
      sessions: { create: u.sessions.map((s) => ({ hash: s.hash, expires: new Date(s.expires) })) },
    },
  });
  added.comptes += 1;
}

for (const run of read('runs.json')) {
  if (await db.getRun(run.id)) continue;
  await db.createRun(migrateRun(run));
  added.runs += 1;
}

console.log(`Importé : ${added.comptes} compte(s), ${added.runs} run(s).`);
await prisma.$disconnect();
