// Donne (ou retire avec --retirer) les droits d'admin à un compte existant.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

try { process.loadEnvFile(join(fileURLToPath(new URL('..', import.meta.url)), '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

const args = process.argv.slice(2);
const username = args.find((a) => !a.startsWith('--'));
if (!username) {
  console.error('Usage : npm run db:admin -- identifiant [--retirer]');
  process.exit(1);
}
const admin = !args.includes('--retirer');
const prisma = new PrismaClient();
const { count } = await prisma.user.updateMany({ where: { usernameKey: username.toLowerCase() }, data: { isAdmin: admin } });
if (!count) {
  console.error(`Aucun compte « ${username} ».`);
  process.exitCode = 1;
} else console.log(`${username} ${admin ? 'est maintenant admin' : 'n’est plus admin'}.`);
await prisma.$disconnect();
