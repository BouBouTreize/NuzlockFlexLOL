// Après un changement d'application Riot, remplace les PUUID enregistrés, retrouvés grâce aux Riot ID.
// Sans --apply : montre seulement ce qui changerait. Relançable sans risque.
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { RiotClient } from '../src/riot.js';

export async function migratePuuids(prisma, riot, apply) {
  const users = await prisma.user.findMany({ where: { riotPuuid: { not: null } } });
  const runs = await prisma.run.findMany();
  const players = [
    ...users.map((u) => ({ puuid: u.riotPuuid, riotId: u.riotId, region: u.riotRegion })),
    ...runs.flatMap((r) => r.data.players.map((p) => ({ puuid: p.puuid, riotId: p.riotId, region: r.data.region }))),
  ];

  // Tout est résolu avant d'écrire : un seul échec et rien n'est modifié.
  const next = new Map();
  const byRiotId = new Map();
  const failed = [];
  for (const { puuid, riotId, region } of players) {
    if (next.has(puuid)) continue;
    const key = riotId.toLowerCase();
    if (!byRiotId.has(key)) {
      try {
        byRiotId.set(key, (await riot.getAccount(region, ...riotId.split('#'))).puuid);
      } catch (e) {
        if (e.status !== 404) throw e;
        byRiotId.set(key, null);
        failed.push(riotId);
      }
    }
    if (byRiotId.get(key)) next.set(puuid, byRiotId.get(key));
  }
  const changed = [...next].filter(([old, fresh]) => old !== fresh).length;
  if (failed.length || !apply || !changed) return { total: next.size, changed, failed, applied: false };

  const swap = (puuid) => next.get(puuid);
  await prisma.$transaction([
    ...users.map((u) => prisma.user.update({ where: { id: u.id }, data: { riotPuuid: swap(u.riotPuuid) } })),
    ...runs.flatMap((r) => [
      prisma.run.update({
        where: { id: r.id, version: r.version },
        data: { version: r.version + 1, data: { ...r.data, players: r.data.players.map((p) => ({ ...p, puuid: swap(p.puuid) })) } },
      }),
      ...r.data.players.map((p, seat) => prisma.runPlayer.update({ where: { runId_seat: { runId: r.id, seat } }, data: { puuid: swap(p.puuid) } })),
    ]),
  ]);
  return { total: next.size, changed, failed, applied: true };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.loadEnvFile(join(fileURLToPath(new URL('..', import.meta.url)), '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaClient();
  try {
    const r = await migratePuuids(prisma, new RiotClient(process.env.API_RIOT.trim()), apply);
    console.log(`${r.changed} identifiant(s) à changer.`);
    if (r.failed.length) console.log(`Riot ID introuvables, rien n’a été modifié : ${r.failed.join(', ')}`);
    else if (r.applied) console.log('Base mise à jour.');
    else if (r.changed) console.log('Rien n’a été modifié. Pour appliquer : npm run db:puuids -- --apply');
  } catch (e) {
    console.error(`Échec, rien n’a été modifié : ${e.message}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
