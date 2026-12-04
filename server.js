import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canManage, seatOf, viewFor } from './src/access.js';
import { AuthError, closeSession, findSession, limiter, login, openSession, register, riotOwner, SESSION_MS } from './src/auth.js';
import { loadChampions } from './src/champions.js';
import { DemoRiot } from './src/demo.js';
import { FailoverRiot } from './src/failover.js';
import { abandonRun, buyChampion, createRun, currentStageIndex, GameError, migrateRun, openBox, pickFromBox, pickStarter, spinRoulette, STARTERS } from './src/game.js';
import { toSnapshot } from './src/lp.js';
import { REGIONS, RiotClient, RiotError } from './src/riot.js';
import { Store } from './src/store.js';
import { syncRun } from './src/sync.js';

const root = dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(join(root, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

const DEMO = process.env.DEMO === '1';
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const POLL_MS = Math.max(15, Number(process.env.POLL_SECONDS) || 30) * 1000;

if (!DEMO && !process.env.API_RIOT) {
  console.error('API_RIOT manquant dans .env (ou lance « npm run demo »).');
  process.exit(1);
}

const dataDir = process.env.DATA_DIR || join(root, 'data');
let riot = DEMO ? new DemoRiot() : new RiotClient(process.env.API_RIOT.trim());
const champions = await loadChampions(dataDir);
const championIds = champions.list.map((c) => c.id);
const championRegions = Object.fromEntries(champions.list.map((c) => [c.id, c.region]));
const store = new Store(dataDir, DEMO ? 'runs-demo.json' : 'runs.json');
store.items.forEach(migrateRun);
const accounts = new Store(dataDir, DEMO ? 'users-demo.json' : 'users.json');
const users = accounts.items;

if (!DEMO && process.env.API_RIOT2?.trim()) {
  // Comptes Riot déjà connus du site, pour traduire les identifiants vers la clé de secours.
  const known = () => [
    ...[...users.values()].flatMap((u) => (u.riot ? [u.riot] : [])),
    ...[...store.items.values()].flatMap((r) => r.players),
  ];
  riot = new FailoverRiot(riot, new RiotClient(process.env.API_RIOT2.trim()), {
    riotIdOf: (puuid) => known().find((p) => p.puuid === puuid)?.riotId,
    puuidOf: (riotId) => known().find((p) => p.riotId.toLowerCase() === riotId.toLowerCase())?.puuid,
  });
}
const loginLimit = limiter(10, 15 * 60_000);
const registerLimit = limiter(20, 3_600_000);
const riotLimit = limiter(10, 60_000);

const listeners = new Map(); // runId -> Set de { res, token }
const status = new Map(); // runId -> { checkedAt, error }
const syncing = new Map(); // runId -> Promise

const view = (run, user) => viewFor(run, user, (puuid) => Boolean(riotOwner(users, puuid)),
  status.has(run.id) ? { ...status.get(run.id), backup: riot.usingBackup === true } : null);

function broadcast(run) {
  for (const { res, token } of listeners.get(run.id) ?? []) {
    // Chaque joueur reçoit sa propre vue ; une session fermée ne reçoit plus rien.
    const user = findSession(users, token);
    if (!user || seatOf(run, user) === -1) res.end();
    else res.write(`data: ${JSON.stringify(view(run, user))}\n\n`);
  }
}

function sync(run) {
  if (!syncing.has(run.id)) {
    const task = (async () => {
      try {
        const changed = await syncRun(run, riot);
        if (changed) store.save();
        status.set(run.id, { checkedAt: Date.now(), error: null });
      } catch (e) {
        console.error(`Synchro ${run.id} :`, e.message);
        store.save(); // des parties ont pu être appliquées avant l'erreur
        status.set(run.id, { checkedAt: Date.now(), error: e instanceof RiotError ? e.message : 'API Riot injoignable.' });
      } finally {
        syncing.delete(run.id);
        broadcast(run);
      }
    })();
    syncing.set(run.id, task);
  }
  return syncing.get(run.id);
}

async function poll() {
  for (const run of store.items.values()) {
    if (run.status === 'active') await sync(run);
  }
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

async function newRun(input, user) {
  const { region } = user.riot;
  if (!Array.isArray(input.teammates) || input.teammates.length !== 4) throw new GameError('Il faut exactement 4 équipiers.');
  const ids = input.teammates.map(parseRiotId);
  const snapshot0 = toSnapshot(await riot.getFlexEntry(region, user.riot.puuid));
  const players = [{ puuid: user.riot.puuid, riotId: user.riot.riotId, snapshot: snapshot0 }];
  for (const [gameName, tagLine] of ids) {
    const account = await riot.getAccount(region, gameName, tagLine);
    const snapshot = toSnapshot(await riot.getFlexEntry(region, account.puuid));
    players.push({ puuid: account.puuid, riotId: `${account.gameName}#${account.tagLine}`, snapshot });
  }
  const run = createRun({
    name: String(input.name ?? '').trim().slice(0, 40) || 'Run sans nom',
    region,
    players,
    winsPerArena: clamp(input.winsPerArena, 1, 5, 1),
    boxCost: clamp(input.boxCost, 10, 500, 50),
  });
  run.ownerId = user.id;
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
  riot: user.riot && { riotId: user.riot.riotId, region: user.riot.region },
};

function requireFree(puuid, user) {
  const owner = riotOwner(users, puuid);
  if (owner && owner !== user) throw new AuthError('Ce compte Riot est déjà associé à un autre compte.', 409);
}

async function authApi(req, res, path) {
  const input = await body(req);
  if (path === '/api/register' || path === '/api/login') {
    const ip = req.socket.remoteAddress;
    let user;
    if (path === '/api/register') {
      registerLimit(ip);
      user = await register(users, input.username, input.password);
    } else {
      loginLimit(`${ip} ${String(input.username).toLowerCase()}`);
      user = await login(users, input.username, input.password);
    }
    const token = openSession(user);
    accounts.save();
    return send(res, 200, { user: profile(user) }, { 'Set-Cookie': sessionCookie(req, token, SESSION_MS / 1000) });
  }

  const token = readToken(req);
  const user = findSession(users, token);
  if (!user) throw new AuthError('Connecte-toi.', 401);

  if (path === '/api/logout') {
    closeSession(user, token);
    accounts.save();
    return send(res, 200, {}, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  if (path === '/api/riot/link') {
    riotLimit(user.id);
    const { region } = input;
    if (!Object.hasOwn(REGIONS, region)) throw new GameError('Région inconnue.');
    const account = await riot.getAccount(region, ...parseRiotId(input.riotId));
    requireFree(account.puuid, user);
    user.riot = { puuid: account.puuid, riotId: `${account.gameName}#${account.tagLine}`, region };
  } else if (path === '/api/riot/unlink') {
    user.riot = null;
  } else {
    return send(res, 404, { error: 'Introuvable.' });
  }
  accounts.save();
  // Les places des runs affichent qui est inscrit.
  for (const run of store.items.values()) broadcast(run);
  send(res, 200, { user: profile(user) });
}

async function api(req, res, path) {
  const token = readToken(req);
  const user = findSession(users, token);

  if (req.method === 'GET' && path === '/api/config') {
    return send(res, 200, {
      demo: DEMO,
      champions,
      regions: Object.entries(REGIONS).map(([id, r]) => ({ id, label: r.label })),
      user: profile(user),
    });
  }
  if (req.method === 'POST' && /^\/api\/(register|login|logout|riot\/\w+)$/.test(path)) return authApi(req, res, path);

  if (!user) return send(res, 401, { error: 'Connecte-toi.' });
  if (!user.riot) return send(res, 403, { error: 'Associe d’abord ton compte Riot.' });

  if (path === '/api/runs') {
    if (req.method === 'GET') {
      const runs = [...store.items.values()].filter((r) => seatOf(r, user) !== -1).sort((a, b) => b.createdAt - a.createdAt);
      return send(res, 200, runs.map((r) => ({
        id: r.id, name: r.name, status: r.status, wins: r.wins, losses: r.losses, createdAt: r.createdAt,
        stage: r.stages[currentStageIndex(r)]?.name ?? null,
        creator: r.ownerId === user.id,
        players: r.players.map((p) => p.riotId),
      })));
    }
    if (req.method === 'POST') {
      const input = await body(req);
      riotLimit(user.id);
      const run = await newRun(input, user);
      store.items.set(run.id, run);
      store.save();
      return send(res, 201, { id: run.id });
    }
  }

  const [, id, action] = /^\/api\/runs\/([\w-]+)(?:\/(\w+))?$/.exec(path) ?? [];
  const run = store.items.get(id);
  // Une run n'existe que pour ses cinq joueurs.
  const seat = run ? seatOf(run, user) : -1;
  if (seat === -1) return send(res, 404, { error: 'Run introuvable, ou tu n’en fais pas partie.' });

  if (req.method === 'GET' && !action) return send(res, 200, view(run, user));
  if (req.method === 'GET' && action === 'events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(view(run, user))}\n\n`);
    const set = listeners.get(id) ?? listeners.set(id, new Set()).get(id);
    const listener = { res, token };
    set.add(listener);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    res.on('close', () => { clearInterval(heartbeat); set.delete(listener); });
    return;
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée.' });

  // La place vient toujours de la session, jamais de la requête.
  const input = await body(req);
  let result = {};
  if (action === 'spin') {
    result = { offer: spinRoulette(run, seat, championIds) };
  } else if (action === 'pick') {
    pickStarter(run, seat, input.championId);
    if (run.status === 'active') await snapshotAll(run);
  } else if (action === 'box') {
    result = { offer: openBox(run, seat, championIds, championRegions) };
  } else if (action === 'boxpick') {
    pickFromBox(run, seat, input.championId);
  } else if (action === 'buy') {
    buyChampion(run, seat, input.championId, championIds);
  } else if (action === 'abandon') {
    if (!canManage(run, user)) return send(res, 403, { error: 'Seul le créateur peut abandonner la run.' });
    abandonRun(run);
  } else if (action === 'refresh') {
    const last = status.get(id)?.checkedAt ?? 0;
    if (Date.now() - last > 10_000) await sync(run);
  } else if (action === 'autodraft' && DEMO) {
    // Pour essayer seul : les starters des équipiers sont tirés automatiquement.
    run.players.forEach((p, i) => {
      while (i !== seat && run.status === 'draft' && p.champions.length < STARTERS) {
        pickStarter(run, i, spinRoulette(run, i, championIds)[0]);
      }
    });
    if (run.status === 'active') await snapshotAll(run);
  } else if (action === 'simulate' && DEMO) {
    if (run.status !== 'active') throw new GameError('La run n’est pas en cours.');
    await riot.simulate(run, input.win === true);
    await syncing.get(id);
    await sync(run);
  } else {
    return send(res, 404, { error: 'Introuvable.' });
  }
  store.save();
  broadcast(run);
  send(res, 200, { ...result, run: view(run, user) });
}

/** Point de départ des LP pris à la fin de la draft ; en cas d'échec on garde celui de la création. */
async function snapshotAll(run) {
  try {
    const snapshots = [];
    for (const p of run.players) snapshots.push(toSnapshot(await riot.getFlexEntry(run.region, p.puuid)));
    run.players.forEach((p, i) => { p.snapshot = snapshots[i]; });
  } catch (e) {
    console.error('Relevé des LP :', e.message);
  }
}

const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};

createServer(async (req, res) => {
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
    res.end(await readFile(join(root, 'public', file[0])));
  } catch (e) {
    const known = e instanceof GameError || e instanceof RiotError || e instanceof AuthError;
    if (!known) console.error(e);
    if (res.headersSent) return res.end();
    const code = e instanceof AuthError ? e.status : e instanceof GameError ? 400 : e.status === 404 ? 404 : known ? 502 : 500;
    send(res, code,
      { error: known ? e.message : 'Erreur interne.' });
  }
}).listen(PORT, HOST, () => {
  console.log(`Nuzlocke Flex${DEMO ? ' (mode démo)' : ''} : http://localhost:${PORT}`);
  poll();
});
