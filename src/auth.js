// Comptes du site : mots de passe, sessions et compte Riot associé.
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export const SESSION_MS = 30 * 24 * 3_600_000;
const MAX_SESSIONS = 10;

export class AuthError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const sha = (token) => createHash('sha256').update(token).digest('hex');
const hashPassword = async (password, salt) => (await derive(password, salt, 64)).toString('hex');
const findByName = (users, name) => [...users.values()].find((u) => u.username.toLowerCase() === name.toLowerCase());

export async function register(users, username, password) {
  if (typeof username !== 'string' || !/^[\w-]{3,20}$/.test(username)) {
    throw new AuthError('Identifiant : 3 à 20 lettres, chiffres, _ ou -.');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    throw new AuthError('Le mot de passe doit faire au moins 8 caractères.');
  }
  const salt = randomBytes(16).toString('hex');
  const hash = await hashPassword(password, salt);
  // Vérifié après le hachage : deux inscriptions simultanées ne peuvent pas prendre le même nom.
  if (findByName(users, username)) throw new AuthError('Cet identifiant est déjà pris.', 409);
  const user = { id: randomUUID(), username, salt, hash, riot: null, sessions: [] };
  users.set(user.id, user);
  return user;
}

export async function login(users, username, password) {
  const user = typeof username === 'string' ? findByName(users, username) : null;
  const given = await hashPassword(String(password).slice(0, 200), user?.salt ?? 'inconnu');
  if (!user || !timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(user.hash, 'hex'))) {
    throw new AuthError('Identifiant ou mot de passe incorrect.', 401);
  }
  return user;
}

/** Seule l'empreinte du jeton est enregistrée. */
export function openSession(user, now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  user.sessions = [...user.sessions.filter((s) => s.expires > now), { hash: sha(token), expires: now + SESSION_MS }]
    .slice(-MAX_SESSIONS);
  return token;
}

export function findSession(users, token, now = Date.now()) {
  if (!token) return null;
  const hash = sha(token);
  return [...users.values()].find((u) => u.sessions.some((s) => s.hash === hash && s.expires > now)) ?? null;
}

export function closeSession(user, token) {
  user.sessions = user.sessions.filter((s) => s.hash !== sha(token));
}

export const riotOwner = (users, puuid) => [...users.values()].find((u) => u.riot?.puuid === puuid) ?? null;

/** Limite les essais répétés (mots de passe, appels à Riot). */
export function limiter(max, windowMs) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) throw new AuthError('Trop d’essais, patiente un peu.', 429);
    hits.set(key, [...recent, now]);
  };
}
