import { plural, REGION_NAMES } from '../utils.js';

// Les huit badges, dans l'ordre de REGION_NAMES : une couleur et une forme par région.
const BADGES = [
  ['#a3a8b8', 'M16 4h16l12 12v16L32 44H16L4 32V16z'],
  ['#3d8be0', 'M24 3C33 17 40 24 40 31a16 14 0 0 1-32 0C8 24 15 17 24 3z'],
  ['#f4b932', 'M24 2l6 12 14-2-8 12 8 12-14-2-6 12-6-12-14 2 8-12-8-12 14 2z'],
  ['#e0679f', 'M24 4a9 9 0 0 1 9 11 9 9 0 0 1 0 18 9 9 0 0 1-18 0 9 9 0 0 1 0-18 9 9 0 0 1 9-11z'],
  ['#45c29a', 'M24 43L7 26C0 18 5 7 14 7c5 0 8 3 10 6 2-3 5-6 10-6 9 0 14 11 7 19z'],
  ['#9a6ad6', 'M24 3l19 15-7 25H12L5 18z'],
  ['#ee6a35', 'M25 3c2 10 15 14 15 27a16 15 0 0 1-32 0c0-6 3-10 7-13 0 4 2 6 4 7 0-8 1-15 6-21z'],
  ['#5da64a', 'M42 6c2 24-10 38-26 36L6 44l2-10C6 18 20 4 42 6z'],
];

function Badge({ region, earned }) {
  const [color, path] = BADGES[Math.max(0, Object.keys(REGION_NAMES).indexOf(region))];
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      {earned ? <>
        <path d={path} fill={color} stroke="#fff" strokeWidth="2" /><path d={path} fill="#fff" opacity=".35" transform="translate(11 8) scale(.42)" />
      </> : <path d={path} fill="#0003" stroke={color} strokeWidth="1.5" strokeDasharray="3 3" opacity=".6" />}
    </svg>
  );
}

/** L'écrin à badges : les huit arènes, puis la Ligue. */
export default function Stages({ run }) {
  let before = 0;
  const items = run.stages.map((s, i) => {
    const done = i < run.stageIndex;
    const current = i === run.stageIndex && run.status === 'active';
    const progress = Math.max(0, Math.min(s.wins, run.wins - before));
    before += s.wins;
    const [prefix, place] = s.name.includes(' : ') ? s.name.split(' : ') : ['', s.name];
    return (
      <li key={i} className={`${done ? 'done' : ''} ${current ? 'current' : ''}`} aria-current={current ? 'step' : undefined}>
        {s.type === 'arena' ? <Badge region={s.region} earned={done} /> : <span className="trophy">{prefix ? i - 7 : '♛'}</span>}
        <b>{place.replace(/^Arène (de |d’)/, '')}</b>
        <small>{done ? s.badge ?? 'Vaincu' : current ? `${progress}/${plural(s.wins, 'victoire')}` : 'À conquérir'}</small>
      </li>
    );
  });
  const earned = Math.min(run.stageIndex, 8);
  return (
    <section className="case">
      <h2>Arènes <small>{plural(earned, 'badge')} sur 8</small></h2>
      <ol className="badges">{items.slice(0, 8)}</ol>
      <h2>La Ligue <small>Conseil des 4, puis le Maître</small></h2>
      <ol className="badges league">{items.slice(8)}</ol>
    </section>
  );
}
