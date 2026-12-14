import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { canManage, seatOf, viewFor } from './src/access.js';
import { AuthError, closeSession, findSession, limiter, login, openSession, register, SESSION_MS } from './src/auth.js';
import { loadChampions } from './src/champions.js';
import { DemoRiot } from './src/demo.js';
import { FailoverRiot } from './src/failover.js';
import { abandonRun, accountsOf, buyChampion, buyRegionBox, championPool, chooseRole, confirmShop, createRun, drawFromWishlist, isRoleLocked, currentStageIndex, GameError, openBox, pickFromBox, pickStarter, replacePlayer, spinRoulette, QUEUE_SIZES, ROLES, setAlternates, startersOf } from './src/game.js';
import { REGIONS, RiotClient, RiotError } from './src/riot.js';
import { ConflictError, Db, MAX_RIOT_ACCOUNTS } from './src/store.js';
import { syncRun } from './src/sync.js';

const root = dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(join(root, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

const DEMO = process.env.DEMO === '1';
const VERCEL = Boolean(process.env.VERCEL);
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const POLL_MS = Math.max(15, Number(process.env.POLL_SECONDS) || 30) * 1000;

// La démo écrit dans sa propre base, pour ne pas mêler les comptes fictifs aux vrais.
const databaseUrl = DEMO ? process.env.DEMO_DATABASE_URL : process.env.DATABASE_URL;
const missing = [!databaseUrl && (DEMO ? 'DEMO_DATABASE_URL' : 'DATABASE_URL'), !DEMO && !process.env.API_RIOT && 'API_RIOT'].filter(Boolean);
if (missing.length) throw new Error(`Variables manquantes (.env ou hébergeur) : ${missing.join(', ')}`);

const db = new Db(new PrismaClient({ datasourceUrl: databaseUrl }));
// Sur Vercel, seul le dossier temporaire est accessible en écriture : il ne sert qu'au cache des champions.
const dataDir = process.env.DATA_DIR || (VERCEL ? join(tmpdir(), 'nuzlocke') : join(root, 'data'));
let riot = DEMO ? new DemoRiot() : new RiotClient(process.env.API_RIOT.trim());
const champions = await loadChampions(dataDir);
const championIds = champions.list.map((c) => c.id);
const championRegions = Object.fromEntries(champions.list.map((c) => [c.id, c.region]));
const championRoles = Object.fromEntries(champions.list.map((c) => [c.id, c.roles]));
/** Les champions que ce joueur peut obtenir. */
const pool = (run, seat) => championPool(run, seat, championIds, championRoles);

if (!DEMO && process.env.API_RIOT2?.trim()) {
  // Les comptes Riot déjà connus du site servent à traduire les identifiants vers la clé de secours.
  riot = new FailoverRiot(riot, new RiotClient(process.env.API_RIOT2.trim()), {
    riotIdOf: (puuid) => db.riotIdOf(puuid),
    puuidOf: (riotId) => db.puuidOf(riotId),
  });
}
const loginLimit = limiter(db, 'login', 10, 15 * 60_000);
const registerLimit = limiter(db, 'register', 20, 3_600_000);
const riotLimit = limiter(db, 'riot', 10, 60_000);

async function view({ run, version, sync: state }, user) {
  const registered = await db.registeredPuuids(run.players.flatMap(accountsOf).map((a) => a.puuid));
  return { ...viewFor(run, user, (puuid) => registered.has(puuid), state), version };
}

/** Vérifie les nouvelles parties d'une run, si la dernière vérification date d'au moins minAge. */
const sync = (id, minAge = POLL_MS) => db.syncRun(id, minAge, async (run) => {
  const before = JSON.stringify(run);
  let error = null;
  try {
    await syncRun(run, riot);
  } catch (e) {
    console.error(`Synchro ${id} :`, e.message);
    error = e instanceof RiotError ? e.message : 'API Riot injoignable.';
  }
  // Des parties ont pu être appliquées avant une erreur.
  return { changed: JSON.stringify(run) !== before, error, backup: riot.usingBackup === true };
});

/** Synchronise toutes les runs en cours, dans la limite du temps donné. */
async function syncAll(budget = Infinity) {
  const start = Date.now();
  for (const id of await db.activeRunIds()) {
    if (Date.now() - start > budget) break;
    await sync(id);
  }
}

async function poll() {
  try { await syncAll(); } catch (e) { console.error('Synchro :', e.message); }
  setTimeout(poll, POLL_MS);
}

async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new GameError('JSON attendu.');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new GameError('Requête trop grande.');
  }
  try { return JSON.parse(raw || '{}') ?? {}; } catch { throw new GameError('JSON invalide.'); }
}

function send(res, code, data, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

const clamp = (value, min, max, fallback) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);

function parseRiotId(raw) {
  const match = /^\s*([^#]{3,16}?)\s*#\s*([\p{L}\p{N}]{2,5})\s*$/u.exec(String(raw));
  if (!match) throw new GameError(`Riot ID invalide : « ${String(raw).slice(0, 40)} » (format Pseudo#TAG).`);
  return match.slice(1);
}

/** Donne à une place les autres comptes de son joueur, sur la région de la run. */
function attachAccounts(run, seat, user, now) {
  setAlternates(run, seat, user.riots.filter((r) => r.region === run.region), now);
}

/** Après l'ajout ou le retrait d'un compte Riot : met à jour les runs du joueur. */
async function refreshRuns(userId, removed = []) {
  const user = await db.findUserById(userId);
  const puuids = [...(user?.riots ?? []).map((r) => r.puuid), ...removed];
  for (const { id } of await db.listRuns(puuids)) {
    await db.updateRun(id, async (run) => {
      // La place retrouvée avec les comptes d'avant le changement.
      const seat = seatOf(run, { riots: puuids.map((puuid) => ({ puuid })) });
      if (seat === -1) return;
      attachAccounts(run, seat, { riots: (user?.riots ?? []).filter((r) => !removed.includes(r.puuid)) });
    });
    await db.indexAccounts(id);
  }
}

/** Dissocie des comptes Riot, après avoir pris en compte les parties déjà terminées. */
async function unlinkAccounts(user, accounts) {
  const puuids = accounts.map((a) => a.puuid);
  for (const run of await db.listRuns(puuids)) if (run.status === 'active') await sync(run.id, 0);
  for (const puuid of puuids) await db.removeRiot(user.id, puuid);
  await refreshRuns(user.id, puuids);
}

/** Le créateur remplace un équipier par un autre Riot ID. */
async function replaceTeammate(id, input, user, ownSeat) {
  const target = input.seat;
  if (!Number.isInteger(target)) throw new GameError('Joueur inconnu.');
  if (target === ownSeat) throw new GameError('Tu ne peux pas te remplacer toi-même.');
  await riotLimit(user.id);
  // Les parties déjà terminées sont prises en compte avec l'ancien joueur.
  await sync(id, 0);
  const { region } = (await db.getRun(id)).run;
  const found = await riot.getAccount(region, ...parseRiotId(input.riotId));
  const account = { puuid: found.puuid, riotId: `${found.gameName}#${found.tagLine}` };
  const owner = await db.findUserByPuuid(account.puuid);
  await db.updateRun(id, async (run) => {
    const now = Date.now();
    const elsewhere = owner && run.players.some((p, i) => i !== target
      && accountsOf(p).some((a) => !a.until && owner.riots.some((r) => r.puuid === a.puuid)));
    if (elsewhere) throw new GameError(`${account.riotId} appartient à un joueur déjà dans l’équipe.`);
    replacePlayer(run, target, account, now);
    if (owner) attachAccounts(run, target, owner, now);
  });
  await db.indexAccounts(id);
}

async function newRun(input, user) {
  const main = user.riots.find((r) => r.riotId === input.account) ?? user.riots[0];
  const { region } = main;
  const queue = ['ranked', 'draft'].includes(input.queue) ? input.queue : 'flex';
  const teammates = input.teammates ?? [];
  if (!Array.isArray(teammates) || !QUEUE_SIZES[queue].includes(teammates.length + 1)) {
    throw new GameError(queue === 'flex' ? 'Il faut exactement 4 équipiers.' : 'En duo, il faut un seul équipier.');
  }
  const ids = teammates.map(parseRiotId);
  const players = [{ puuid: main.puuid, riotId: main.riotId }];
  for (const [gameName, tagLine] of ids) {
    const account = await riot.getAccount(region, gameName, tagLine);
    players.push({ puuid: account.puuid, riotId: `${account.gameName}#${account.tagLine}` });
  }
  const run = createRun({
    name: String(input.name ?? '').trim().slice(0, 40) || 'Run sans nom',
    region,
    players,
    winsPerArena: clamp(input.winsPerArena, 1, 5, 1),
    mode: ['role', 'hard'].includes(input.mode) ? input.mode : 'easy',
    bonus: input.bonus === true,
    queue,
  });
  run.ownerId = user.id;

  const owners = [user];
  for (const p of run.players.slice(1)) {
    const owner = await db.findUserByPuuid(p.puuid);
    if (owner && owners.some((o) => o?.id === owner.id)) throw new GameError(`${p.riotId} appartient à un joueur déjà dans l’équipe.`);
    owners.push(owner);
  }
  // Comptes connus dès la création : utilisables depuis le début de la run.
  for (const [seat, owner] of owners.entries()) if (owner) attachAccounts(run, seat, owner, 0);
  return run;
}

// ---------- Comptes ----------

const readToken = (req) => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? null;

function sessionCookie(req, token, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

const profile = (user) => user && {
  username: user.username,
  admin: user.admin === true,
  riots: user.riots.map(({ riotId, region }) => ({ riotId, region })),
};

async function authApi(req, res, path) {
  const input = await body(req);
  if (path === '/api/register' || path === '/api/login') {
    // Sur Vercel, l'adresse du visiteur est transmise par le proxy.
    const ip = (VERCEL && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress;
    let user;
    if (path === '/api/register') {
      await registerLimit(ip);
      user = await register(db, input.username, input.password);
    } else {
      await loginLimit(`${ip} ${String(input.username).toLowerCase().slice(0, 40)}`);
      user = await login(db, input.username, input.password);
    }
    const token = await openSession(db, user);
    return send(res, 200, { user: profile(user) }, { 'Set-Cookie': sessionCookie(req, token, SESSION_MS / 1000) });
  }

  const token = readToken(req);
  const user = await findSession(db, token);
  if (!user) throw new AuthError('Connecte-toi.', 401);

  if (path === '/api/logout') {
    await closeSession(db, user, token);
    return send(res, 200, {}, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  if (path === '/api/riot/link') {
    await riotLimit(user.id);
    const { region } = input;
    if (!Object.hasOwn(REGIONS, region)) throw new GameError('Région inconnue.');
    const full = `Tu as déjà ${MAX_RIOT_ACCOUNTS} comptes Riot : dissocies-en un d’abord.`;
    if (user.riots.length >= MAX_RIOT_ACCOUNTS) throw new GameError(full);
    const account = await riot.getAccount(region, ...parseRiotId(input.riotId));
    const added = await db.addRiot(user.id, { puuid: account.puuid, riotId: `${account.gameName}#${account.tagLine}`, region });
    if (added === 'full') throw new GameError(full);
    if (added === 'taken') throw new AuthError('Ce compte Riot est déjà associé.', 409);
    await refreshRuns(user.id);
  } else if (path === '/api/riot/unlink') {
    const account = user.riots.find((r) => r.riotId === input.riotId);
    if (!account) throw new GameError('Ce compte Riot n’est pas associé au tien.');
    await unlinkAccounts(user, [account]);
  } else {
    return send(res, 404, { error: 'Introuvable.' });
  }
  send(res, 200, { user: profile(await db.findUserById(user.id)) });
}

async function adminApi(req, res, path, user) {
  // Invisible pour les autres : même réponse qu'une adresse inexistante.
  if (!user?.admin) return send(res, 404, { error: 'Introuvable.' });
  if (req.method === 'GET' && path === '/api/admin/users') {
    const users = await db.listUsers();
    return send(res, 200, users.map((u) => ({ id: u.id, ...profile(u), runs: u.runs, you: u.id === user.id })));
  }
  const [, id, action] = /^\/api\/admin\/users\/([\w-]+)\/(unlink|delete)$/.exec(path) ?? [];
  if (req.method !== 'POST' || !action) return send(res, 404, { error: 'Introuvable.' });
  await body(req); // exige du JSON, ce qu'un formulaire d'un autre site ne peut pas envoyer
  const target = await db.findUserById(id);
  if (!target) return send(res, 404, { error: 'Compte introuvable.' });
  if (action === 'unlink') {
    await unlinkAccounts(target, target.riots);
  } else {
    if (id === user.id) throw new GameError('Tu ne peux pas supprimer ton propre compte.');
    await unlinkAccounts(target, target.riots);
    await db.deleteUser(id);
  }
  console.log(`Admin ${user.username} : ${action} ${target.username}`);
  send(res, 200, {});
}

/** Appel d'un planificateur externe : synchronise les runs même quand personne n'a le site ouvert. */
async function cron(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return send(res, 404, { error: 'Introuvable.' });
  await syncAll(50_000);
  send(res, 200, { ok: true });
}

async function api(req, res, path) {
  if (req.method === 'GET' && path === '/api/cron') return cron(req, res);
  const user = await findSession(db, readToken(req));

  if (req.method === 'GET' && path === '/api/config') {
    return send(res, 200, {
      demo: DEMO,
      champions,
      regions: Object.entries(REGIONS).map(([id, r]) => ({ id, label: r.label })),
      user: profile(user),
    });
  }
  if (req.method === 'POST' && /^\/api\/(register|login|logout|riot\/\w+)$/.test(path)) return authApi(req, res, path);

  if (path.startsWith('/api/admin/')) return adminApi(req, res, path, user);

  if (!user) return send(res, 401, { error: 'Connecte-toi.' });
  if (!user.riots.length) return send(res, 403, { error: 'Associe d’abord ton compte Riot.' });

  if (path === '/api/runs') {
    if (req.method === 'GET') {
      const runs = (await db.listRuns(user.riots.map((r) => r.puuid))).filter((r) => seatOf(r, user) !== -1);
      return send(res, 200, runs.map((r) => ({
        id: r.id, name: r.name, status: r.status, wins: r.wins, losses: r.losses, createdAt: r.createdAt,
        stage: r.stages[currentStageIndex(r)]?.name ?? null,
        creator: r.ownerId === user.id,
        queue: r.settings.queue,
        players: r.players.map((p) => p.riotId),
      })));
    }
    if (req.method === 'POST') {
      const input = await body(req);
      await riotLimit(user.id);
      const run = await newRun(input, user);
      await db.createRun(run);
      return send(res, 201, { id: run.id });
    }
  }

  const [, id, action] = /^\/api\/runs\/([\w-]+)(?:\/(\w+))?$/.exec(path) ?? [];
  let entry = id ? await db.getRun(id) : null;
  // Une run n'existe que pour ses joueurs.
  const seat = entry ? seatOf(entry.run, user) : -1;
  if (seat === -1) return send(res, 404, { error: 'Run introuvable, ou tu n’en fais pas partie.' });

  if (req.method === 'GET' && !action) {
    // Le navigateur interroge cette route régulièrement : c'est elle qui fait avancer le suivi.
    if (entry.run.status === 'active') {
      await sync(id);
      entry = await db.getRun(id);
    }
    return send(res, 200, await view(entry, user));
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée.' });

  // La place vient toujours de la session, jamais de la requête.
  const input = await body(req);
  let result = {};
  if (action === 'refresh') {
    await sync(id, 10_000);
  } else if (action === 'simulate' && DEMO) {
    if (entry.run.status !== 'active') throw new GameError('La run n’est pas en cours.');
    await riot.simulate(entry.run, input.win === true);
    await sync(id, 0);
  } else if (action === 'replace') {
    if (!canManage(entry.run, user)) return send(res, 403, { error: 'Seul le créateur peut remplacer un joueur.' });
    await replaceTeammate(id, input, user, seat);
  } else {
    const change = actions[action];
    if (!change || (['autodraft', 'autoconfirm'].includes(action) && !DEMO)) return send(res, 404, { error: 'Introuvable.' });
    if (action === 'abandon' && !canManage(entry.run, user)) return send(res, 403, { error: 'Seul le créateur peut abandonner la run.' });
    result = await db.updateRun(id, (run) => change(run, seat, input));
  }
  send(res, 200, { ...result, run: await view(await db.getRun(id), user) });
}

/** Actions d'un joueur : chacune modifie la run et renvoie ce qu'il faut ajouter à la réponse. */
const actions = {
  role(run, seat, input) {
    chooseRole(run, seat, input.role);
    return {};
  },
  spin: (run, seat) => ({ offer: spinRoulette(run, seat, pool(run, seat)) }),
  pick(run, seat, input) {
    pickStarter(run, seat, input.championId);
    return {};
  },
  wishlist: (run, seat, input) => ({ championId: drawFromWishlist(run, seat, input.championIds, pool(run, seat)) }),
  box: (run, seat) => ({ offer: openBox(run, seat, pool(run, seat), championRegions) }),
  regionbox: (run, seat, input) => ({ offer: buyRegionBox(run, seat, input.region, pool(run, seat), championRegions) }),
  boxpick(run, seat, input) {
    pickFromBox(run, seat, input.championId);
    return {};
  },
  buy(run, seat, input) {
    buyChampion(run, seat, input.championId, pool(run, seat));
    return {};
  },
  confirm(run, seat) {
    confirmShop(run, seat);
    return {};
  },
  abandon(run) {
    abandonRun(run);
    return {};
  },
  // Pour essayer seul : les équipiers ouvrent leurs lootbox offertes et confirment.
  autoconfirm(run, seat) {
    run.players.forEach((p, i) => {
      if (i === seat || p.ready) return;
      while (p.boxOffer || p.freeBoxes.length) {
        pickFromBox(run, i, openBox(run, i, pool(run, i), championRegions)[0]);
      }
      confirmShop(run, i);
    });
    return {};
  },
  // Pour essayer seul : les starters des équipiers sont tirés automatiquement.
  autodraft(run, seat) {
    run.players.forEach((p, i) => {
      if (i === seat) return;
      if (isRoleLocked(run) && !p.role) chooseRole(run, i, ROLES.find((r) => !run.players.some((o) => o.role === r)));
      while (run.status === 'draft' && p.champions.length < startersOf(p)) {
        pickStarter(run, i, spinRoulette(run, i, pool(run, i))[0]);
      }
    });
    return {};
  },
};

// Chemins écrits en toutes lettres pour que Vercel embarque les fichiers.
const FILES = {
  '/': [new URL('./dist/index.html', import.meta.url), 'text/html'],
  '/assets/index.js': [new URL('./dist/assets/index.js', import.meta.url), 'text/javascript'],
  '/assets/index.css': [new URL('./dist/assets/index.css', import.meta.url), 'text/css'],
};

export default async function handler(req, res) {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path.startsWith('/api/')) return await api(req, res, path);
    const font = /^\/fonts\/([a-z0-9-]+\.woff2)$/.exec(path)?.[1];
    if (font) {
      const data = await readFile(join(root, 'public', 'fonts', font)).catch(() => null);
      if (!data) return send(res, 404, { error: 'Introuvable.' });
      res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=86400' });
      return res.end(data);
    }
    const file = FILES[path];
    if (!file) return send(res, 404, { error: 'Introuvable.' });
    res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` });
    res.end(await readFile(file[0]));
  } catch (e) {
    const known = [GameError, RiotError, AuthError, ConflictError].some((type) => e instanceof type);
    if (!known) console.error(e);
    if (res.headersSent) return res.end();
    const code = e instanceof AuthError || e instanceof ConflictError ? e.status : e instanceof GameError ? 400 : e.status === 404 ? 404 : known ? 502 : 500;
    send(res, code,
      { error: known ? e.message : 'Erreur interne.' });
  }
}

// En local ou sur un serveur classique : écoute HTTP et synchro en continu. Vercel appelle handler directement.
if (!VERCEL) {
  createServer(handler).listen(PORT, HOST, () => {
    console.log(`Nuzlocke Flex${DEMO ? ' (mode démo)' : ''} : http://localhost:${PORT}`);
    poll();
  });
}
