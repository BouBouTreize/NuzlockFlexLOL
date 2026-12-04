// Détection des parties terminées et application à la run.
import { applyMatch, isHard, rollRoles } from './game.js';
import { isUpdated, settle, toSnapshot } from './lp.js';
import { FLEX_QUEUE_ID } from './riot.js';

export const LP_TIMEOUT = 10 * 60_000;

export function readMatch(run, dto) {
  const { info, metadata } = dto;
  const found = run.players.map((p) => info.participants.find((x) => x.puuid === p.puuid));
  const involved = found.flatMap((p, i) => (p ? [i] : []));
  const start = info.gameStartTimestamp;
  const end = info.gameEndTimestamp ?? start + info.gameDuration * 1000;
  const base = { id: metadata.matchId, start, end, involved };
  if (info.queueId !== FLEX_QUEUE_ID) return { ...base, kind: 'skip' };
  const remake = info.gameDuration < 300 || info.participants.some((p) => p.gameEndedInEarlySurrender);
  if (remake) return { ...base, kind: 'skip' };
  const fullTeam = involved.length === run.players.length && new Set(found.map((p) => p.teamId)).size === 1;
  if (!fullTeam) return { ...base, kind: 'partial', wins: found.map((p) => p?.win ?? false) };
  return { ...base, kind: 'team', win: found[0].win, picks: found.map((p) => p.championId), positions: found.map((p) => p.teamPosition) };
}

/** Renvoie true si l'état de la run a changé. */
export async function syncRun(run, riot, now = Date.now) {
  if (run.status !== 'active') return false;

  const processed = new Set(run.processed);
  const ids = new Set();
  for (const player of run.players) {
    for (const id of await riot.getMatchIds(run.region, player.puuid, run.activeAt - 3_600_000)) {
      if (!processed.has(id)) ids.add(id);
    }
  }

  const matches = [];
  const puuids = run.players.map((p) => p.puuid);
  for (const id of ids) matches.push(readMatch(run, await riot.getMatch(run.region, id, puuids)));
  matches.sort((a, b) => a.start - b.start);

  let changed = false;
  for (const match of matches) {
    if (run.status !== 'active') break;
    if (match.start < run.activeAt || match.kind === 'skip') {
      run.processed.push(match.id);
      changed = true;
      continue;
    }

    // Mode difficile : les rôles suivants sont révélés sans attendre la mise à jour des LP.
    if (match.kind === 'team' && isHard(run) && !run.nextRoles) {
      run.nextRoles = rollRoles(now());
      changed = true;
    }

    // Les parties jouées sans l'équipe complète ne comptent pas, mais déplacent les LP.
    const after = [];
    for (const i of match.involved) {
      after[i] = toSnapshot(await riot.getFlexEntry(run.region, run.players[i].puuid));
    }
    // La run a pu être abandonnée pendant les appels réseau.
    if (run.status !== 'active') break;

    const since = run.pending?.matchId === match.id ? run.pending.since : now();
    const ready = match.involved.every((i) => isUpdated(run.players[i].snapshot, after[i]));
    if (!ready && now() - since < LP_TIMEOUT) {
      const win = match.kind === 'team' ? match.win : null;
      changed ||= run.pending?.matchId !== match.id;
      run.pending = { matchId: match.id, since, win };
      break; // on garde l'ordre chronologique : nouvel essai au prochain passage
    }

    const gains = [];
    for (const i of match.involved) {
      const player = run.players[i];
      const won = match.kind === 'team' ? match.win : match.wins[i];
      const result = settle(player.snapshot, after[i], won);
      player.snapshot = result.next;
      gains[i] = { lp: result.lp, estimated: result.estimated };
    }
    if (match.kind === 'team') applyMatch(run, match, gains, now());
    run.processed.push(match.id);
    run.pending = null;
    changed = true;
  }
  return changed;
}
