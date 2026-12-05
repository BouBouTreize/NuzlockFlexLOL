// Liste des champions depuis Data Dragon, avec copie locale en secours.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://ddragon.leagueoflegends.com';
// Région principale de chaque champion, relevée sur le site Universe de Riot (Data Dragon ne la donne pas).
const REGIONS = JSON.parse(readFileSync(new URL('./regions.json', import.meta.url), 'utf8'));
// Postes habituels de chaque champion (données Meraki Analytics), pour le mode facile.
const ROLES = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
// Un champion pas encore classé, par exemple tout juste sorti, reste ouvert à tous les postes.
const ANY_ROLE = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const complete = (champions) => ({
  ...champions,
  list: champions.list.map((c) => ({ ...c, region: REGIONS[c.slug] ?? 'runeterra', roles: ROLES[c.slug] ?? ANY_ROLE })),
});

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Data Dragon : ${res.status}`);
  return res.json();
}

export async function loadChampions(dir) {
  const cache = join(dir, 'champions.json');
  try {
    const [version] = await json(`${BASE}/api/versions.json`);
    const { data } = await json(`${BASE}/cdn/${version}/data/fr_FR/champion.json`);
    const champions = {
      version,
      list: Object.values(data).map((c) => ({ id: Number(c.key), slug: c.id, name: c.name })),
    };
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(cache, JSON.stringify(champions));
    } catch (e) {
      // Le cache n'est qu'un secours : ne pas bloquer le site s'il ne peut pas être écrit.
      console.warn(`Cache des champions non écrit : ${e.message}`);
    }
    return complete(champions);
  } catch (e) {
    try {
      return complete(JSON.parse(readFileSync(cache, 'utf8')));
    } catch {
      throw new Error(`Impossible de charger les champions : ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ''}`);
    }
  }
}
