// Comptes du site : mots de passe, sessions et comptes Riot associés.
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

export async function register(db, username, password) {
  if (typeof username !== 'string' || !/^[\w-]{3,20}$/.test(username)) {
    throw new AuthError('Identifiant : 3 à 20 lettres, chiffres, _ ou -.');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    throw new AuthError('Le mot de passe doit faire au moins 8 caractères.');
  }
  const salt = randomBytes(16).toString('hex');
  const hash = await hashPassword(password, salt);
  const user = { id: randomUUID(), username, salt, hash, riots: [] };
  // La base garantit que deux inscriptions simultanées ne prennent pas le même nom.
  if (!await db.createUser(user)) throw new AuthError('Cet identifiant est déjà pris.', 409);
  return user;
}

export async function login(db, username, password) {
  const user = typeof username === 'string' ? await db.findUserByName(username) : null;
  const given = await hashPassword(String(password).slice(0, 200), user?.salt ?? 'inconnu');
  if (!user || !timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(user.hash, 'hex'))) {
    throw new AuthError('Identifiant ou mot de passe incorrect.', 401);
  }
  return user;
}

/** Seule l'empreinte du jeton est enregistrée. */
export async function openSession(db, user, now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  await db.addSession(user.id, sha(token), now + SESSION_MS, MAX_SESSIONS);
  return token;
}

export async function findSession(db, token, now = Date.now()) {
  return token ? db.findUserBySession(sha(token), now) : null;
}

export const closeSession = (db, user, token) => db.removeSession(user.id, sha(token));

/** Limite les essais répétés (mots de passe, appels à Riot). */
export function limiter(db, name, max, windowMs) {
  return async (key) => {
    if (await db.hit(`${name} ${key}`, windowMs) > max) throw new AuthError('Trop d’essais, patiente un peu.', 429);
  };
}
