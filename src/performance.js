// Note chaque joueur d'une partie, pour le bonus de performance.
// La partie est découpée en tranches de 5 minutes grâce à sa chronologie ; la note est la moyenne des tranches.

const WINDOW_MS = 5 * 60_000;
/** La phase de lane est jugée sur les tranches qui commencent avant ce moment. */
const LANE_END_MS = 15 * 60_000;
export const WEIGHTS = { lane: 25, damage: 25, participation: 20, kills: 15, assists: 15 };
const DEATH_PENALTY = 10;

const clamp = (x) => Math.max(0, Math.min(1, x));
const share = (part, total) => (total > 0 ? part / total : 0);
const sum = (list, key) => list.reduce((total, s) => total + s[key], 0);

/** Note sur 100 d'un joueur, à partir de ses statistiques et de celles de son équipe. */
function rate(mine, team) {
  const teamKills = sum(team, 'kills');
  // Chaque critère est ramené entre 0 et 1 : 40 % des dégâts ou la moitié des kills de l'équipe donnent le maximum.
  const parts = {
    damage: clamp(share(mine.damage, sum(team, 'damage')) * 2.5),
    participation: clamp(share(mine.kills + mine.assists, teamKills)),
    kills: clamp(share(mine.kills, teamKills) * 2),
    assists: clamp(share(mine.assists, teamKills) * 1.5),
    // Face à l'adversaire du même poste : 50 % = à égalité, 60 % de l'or et de l'expérience = lane écrasée.
    ...(mine.lane !== null && { lane: clamp(0.5 + (mine.lane - 0.5) * 5) }),
  };
  const used = Object.keys(parts);
  const score = used.reduce((total, k) => total + parts[k] * WEIGHTS[k], 0) / used.reduce((total, k) => total + WEIGHTS[k], 0);
  return score * 100 - share(mine.deaths, sum(team, 'deaths')) * DEATH_PENALTY;
}

const opponentOf = (participants, me) => me.teamPosition
  && participants.find((p) => p.teamId !== me.teamId && p.teamPosition === me.teamPosition);

/** Statistiques de chaque participant entre deux instants de la chronologie. */
function windowStats(frames, participants, from, to) {
  const frameAt = (time) => frames.filter((f) => f.timestamp <= time + 1000).at(-1) ?? frames[0];
  const [first, last] = [frameAt(from), frameAt(to)];
  const kills = frames.flatMap((f) => f.events ?? [])
    .filter((e) => e.type === 'CHAMPION_KILL' && e.timestamp > from && e.timestamp <= to);
  const value = (frame, p) => frame.participantFrames[p.participantId];
  const wealth = (p) => value(last, p).totalGold + value(last, p).xp;
  const damage = (frame, p) => value(frame, p).damageStats.totalDamageDoneToChampions;
  return new Map(participants.map((p) => {
    const opponent = from < LANE_END_MS && opponentOf(participants, p);
    return [p.participantId, {
      damage: damage(last, p) - damage(first, p),
      kills: kills.filter((e) => e.killerId === p.participantId).length,
      assists: kills.filter((e) => e.assistingParticipantIds?.includes(p.participantId)).length,
      deaths: kills.filter((e) => e.victimId === p.participantId).length,
      lane: opponent ? share(wealth(p), wealth(p) + wealth(opponent)) : null,
    }];
  }));
}

function fromTimeline(participants, players, frames) {
  const duration = frames.at(-1).timestamp;
  const totals = players.map(() => 0);
  for (let from = 0; from < duration; from += WINDOW_MS) {
    const to = Math.min(from + WINDOW_MS, duration);
    const stats = windowStats(frames, participants, from, to);
    const team = participants.filter((p) => p.teamId === players[0].teamId).map((p) => stats.get(p.participantId));
    // La dernière tranche, souvent incomplète, pèse selon sa durée.
    players.forEach((p, i) => { totals[i] += rate(stats.get(p.participantId), team) * (to - from); });
  }
  return totals.map((total) => total / duration);
}

/** Sans chronologie : une seule note sur les statistiques de fin de partie. */
function fromSummary(participants, players) {
  const wealth = (p) => (p.goldEarned ?? 0) + (p.champExperience ?? 0);
  const stats = (p) => {
    const opponent = opponentOf(participants, p);
    return {
      damage: p.totalDamageDealtToChampions ?? 0,
      kills: p.kills ?? 0,
      assists: p.assists ?? 0,
      deaths: p.deaths ?? 0,
      lane: opponent ? share(wealth(p), wealth(p) + wealth(opponent)) : null,
    };
  };
  const team = participants.filter((p) => p.teamId === players[0].teamId).map(stats);
  return players.map((p) => rate(stats(p), team));
}

/** Une note par puuid donné, dans le même ordre. timeline peut être null. */
export function scorePlayers(match, timeline, puuids) {
  const { participants } = match.info;
  const players = puuids.map((puuid) => participants.find((p) => p.puuid === puuid));
  const frames = timeline?.info?.frames;
  const detailed = frames?.length > 1 && participants.every((p) => p.participantId);
  const scores = detailed ? fromTimeline(participants, players, frames) : fromSummary(participants, players);
  return scores.map((s) => Math.round(s * 10) / 10);
}
