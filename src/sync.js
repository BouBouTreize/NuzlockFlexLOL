// Détection des parties terminées et application à la run.
import { accountsOf, applyMatch, playableAt } from './game.js';
import { scorePlayers } from './performance.js';
import { QUEUE_IDS } from './riot.js';

/** Un compte dissocié est encore surveillé ce temps-là, pour les parties jouées juste avant. */
const UNLINKED_GRACE = 24 * 3_600_000;

const queueOf = (run) => QUEUE_IDS[run.settings.queue ?? 'flex'];

export function readMatch(run, dto) {
  const { info, metadata } = dto;
  const start = info.gameStartTimestamp;
  // Chaque place peut jouer avec n'importe lequel de ses comptes.
  const used = run.players.map((p) => accountsOf(p)
    .find((a) => playableAt(a, start) && info.participants.some((x) => x.puuid === a.puuid)));
  const found = used.map((a) => a && info.participants.find((x) => x.puuid === a.puuid));
  const involved = found.flatMap((p, i) => (p ? [i] : []));
  const end = info.gameEndTimestamp ?? start + info.gameDuration * 1000;
  const base = { id: metadata.matchId, start, end, involved, puuids: used.map((a) => a?.puuid), riotIds: used.map((a) => a?.riotId) };
  if (info.queueId !== queueOf(run)) return { ...base, kind: 'skip' };
  const remake = info.gameDuration < 300 || info.participants.some((p) => p.gameEndedInEarlySurrender);
  if (remake) return { ...base, kind: 'skip' };
  const fullTeam = involved.length === run.players.length && new Set(found.map((p) => p.teamId)).size === 1;
  if (!fullTeam) return { ...base, kind: 'partial' };
  // En solo, les 4 autres de l'équipe servent de point de comparaison au bonus de performance.
  const mates = run.players.length > 1 ? [] : info.participants
    .filter((p) => p.teamId === found[0].teamId && p.puuid !== found[0].puuid)
    .map((p) => p.puuid);
  return { ...base, kind: 'team', win: found[0].win, picks: found.map((p) => p.championId), positions: found.map((p) => p.teamPosition), mates };
}

/** Renvoie true si l'état de la run a changé. */
export async function syncRun(run, riot, now = Date.now) {
  if (run.status !== 'active') return false;

  const processed = new Set(run.processed);
  const ids = new Set();
  const accounts = run.players.flatMap(accountsOf).filter((a) => !a.until || now() - a.until < UNLINKED_GRACE);
  for (const account of accounts) {
    for (const id of await riot.getMatchIds(run.region, account.puuid, run.activeAt - 3_600_000, queueOf(run))) {
      if (!processed.has(id)) ids.add(id);
    }
  }

  const matches = [];
  const puuids = accounts.map((a) => a.puuid);
  for (const id of ids) {
    const dto = await riot.getMatch(run.region, id, puuids);
    matches.push({ ...readMatch(run, dto), dto });
  }
  matches.sort((a, b) => a.start - b.start);

  let changed = false;
  for (const { dto, ...match } of matches) {
    if (run.status !== 'active') break;
    // Seules les parties jouées par tous les joueurs de la run, pendant la run, comptent.
    if (match.start >= run.activeAt && match.kind === 'team') {
      if (run.settings.bonus) Object.assign(match, await scoresOf(run, riot, match, dto));
      // La run a pu être abandonnée pendant les appels réseau.
      if (run.status !== 'active') break;
      applyMatch(run, match, now());
    }
    run.processed.push(match.id);
    changed = true;
  }
  return changed;
}

async function scoresOf(run, riot, match, dto) {
  let timeline = null;
  try {
    timeline = await riot.getTimeline?.(run.region, match.id);
  } catch (e) {
    // Sans chronologie, la note se fait sur les statistiques de fin de partie.
    console.warn(`Chronologie de ${match.id} indisponible : ${e.message}`);
  }
  const all = scorePlayers(dto, timeline, [...match.puuids, ...match.mates]);
  return { scores: all.slice(0, match.puuids.length), mateScores: all.slice(match.puuids.length) };
}
