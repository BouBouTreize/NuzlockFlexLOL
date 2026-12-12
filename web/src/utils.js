export const STARTERS = 3;
export const WISH_SIZE = 3;
export const MAX_RIOT_ACCOUNTS = 3;

export const REGION_NAMES = {
  demacia: 'Demacia', bilgewater: 'Bilgewater', piltover: 'Piltover', ionia: 'Ionia',
  zaun: 'Zaun', 'mount-targon': 'Targon', freljord: 'Freljord', noxus: 'Noxus',
  // Sans arène : ces régions ne servent qu'aux lootbox achetées.
  shurima: 'Shurima', 'shadow-isles': 'Îles Obscures', void: 'Néant', ixtal: 'Ixtal', 'bandle-city': 'Bandle',
  // Tous les champions sans région attitrée.
  runeterra: 'Runeterra',
};
const OF_REGION = { 'shadow-isles': 'des Îles Obscures', void: 'du Néant' };
export const ofRegion = (region) => OF_REGION[region] ?? `${/^[aeiou]/i.test(REGION_NAMES[region]) ? 'd’' : 'de '}${REGION_NAMES[region]}`;
export const boxName = (region) => (region ? `Lootbox ${ofRegion(region)}` : 'Lootbox gratuite');

export const ROLE_NAMES = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };

/** Nom du type de run, d'après sa file et son nombre de joueurs. */
export const runType = (queue, size) => (queue === 'flex' ? 'Équipe Flex' : `${size === 1 ? 'Solo' : 'Duo'} ${queue === 'ranked' ? 'classé' : 'draft'}`);
/** La partie à lancer, selon le type de run. */
export const QUEUE_GAMES = { flex: 'une Flex à 5', ranked: 'une classée Solo/Duo', draft: 'une draft normale' };

export const MODE_NAMES = { role: 'Facile', easy: 'Normal', hard: 'Difficile' };

export const STATUS = { draft: 'Draft des starters', active: 'En cours', won: 'Ligue remportée', lost: 'Run perdue', abandoned: 'Abandonnée' };

export const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
export const simplify = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
export const byName = (a, b) => a.name.localeCompare(b.name, 'fr');

export const portrait = (champion) => `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${champion.slug}_0.jpg`;
export const splash = (champion) => `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${champion.slug}_0.jpg`;
