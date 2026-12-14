import { plural } from '../utils.js';

// Un badge par région : une couleur et une forme à son image.
const BADGES = {
  demacia: ['#b9c4dc', 'M24 3l19 6v13c0 12-8 20-19 23C13 42 5 34 5 22V9z'],
  bilgewater: ['#3d8be0', 'M24 3C33 17 40 24 40 31a16 14 0 0 1-32 0C8 24 15 17 24 3z'],
  piltover: ['#f4b932', 'M39.5 19.9L45.7 20.6L45.7 27.4L39.5 28.1L37.9 32.0L41.8 36.9L36.9 41.8L32.0 37.9L28.1 39.5L27.4 45.7L20.6 45.7L19.9 39.5L16.0 37.9L11.1 41.8L6.2 36.9L10.1 32.0L8.5 28.1L2.3 27.4L2.3 20.6L8.5 19.9L10.1 16.0L6.2 11.1L11.1 6.2L16.0 10.1L19.9 8.5L20.6 2.3L27.4 2.3L28.1 8.5L32.0 10.1L36.9 6.2L41.8 11.1L37.9 16.0z'],
  ionia: ['#e0679f', 'M24 4c6 7 8 13 6 19 4-6 9-9 15-8 0 15-9 26-21 26S3 30 3 15c6-1 11 2 15 8-2-6 0-12 6-19z'],
  zaun: ['#8fd13a', 'M17 4h14v5h-2v9l12 19c2 4 0 7-4 7H11c-4 0-6-3-4-7l12-19V9h-2z'],
  'mount-targon': ['#9a6ad6', 'M24 2l5 17 17 5-17 5-5 17-5-17-17-5 17-5z'],
  freljord: ['#5fc8ec', 'M19.5 16.2L20.1 12.1L17.0 7.4L18.2 3.8L20.7 6.8L20.9 1.7L27.1 1.7L27.3 6.8L29.8 3.8L31.0 7.4L27.9 12.1L28.5 16.2L32.4 14.7L34.8 9.6L38.6 8.9L37.2 12.5L41.7 10.1L44.9 15.6L40.5 18.3L44.4 18.9L41.9 21.8L36.2 21.4L33.0 24.0L36.2 26.6L41.9 26.2L44.4 29.1L40.5 29.7L44.9 32.4L41.7 37.9L37.2 35.5L38.6 39.1L34.8 38.4L32.4 33.3L28.5 31.8L27.9 35.9L31.0 40.6L29.8 44.2L27.3 41.2L27.1 46.3L20.9 46.3L20.7 41.2L18.2 44.2L17.0 40.6L20.1 35.9L19.5 31.8L15.6 33.3L13.2 38.4L9.4 39.1L10.8 35.5L6.3 37.9L3.1 32.4L7.5 29.7L3.6 29.1L6.1 26.2L11.8 26.6L15.0 24.0L11.8 21.4L6.1 21.8L3.6 18.9L7.5 18.3L3.1 15.6L6.3 10.1L10.8 12.5L9.4 8.9L13.2 9.6L15.6 14.7z'],
  noxus: ['#c8392f', 'M21 3h6v7c5-4 11-5 15-2 4 8 3 17-3 23-3-4-7-6-12-5v19h-6V26c-5-1-9 1-12 5-6-6-7-15-3-23 4-3 10-2 15 2z'],
  shurima: ['#f0932a', 'M24.0 2.0L27.6 10.5L35.0 4.9L33.9 14.1L43.1 13.0L37.5 20.4L46.0 24.0L37.5 27.6L43.1 35.0L33.9 33.9L35.0 43.1L27.6 37.5L24.0 46.0L20.4 37.5L13.0 43.1L14.1 33.9L4.9 35.0L10.5 27.6L2.0 24.0L10.5 20.4L4.9 13.0L14.1 14.1L13.0 4.9L20.4 10.5z'],
  'shadow-isles': ['#45c29a', 'M24 3c10 0 17 8 17 18v24l-6-5-5 5-6-5-6 5-5-5-6 5V21C7 11 14 3 24 3z'],
  ixtal: ['#5da64a', 'M42 6c2 24-10 38-26 36L6 44l2-10C6 18 20 4 42 6z'],
  void: ['#b04bd8', 'M2 24C10 12 17 8 24 8s14 4 22 16c-8 12-15 16-22 16S10 36 2 24z'],
};

function Badge({ region, earned }) {
  const [color, path] = BADGES[region] ?? BADGES.demacia;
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
        <b>{place.replace(/^Arène (de |d’|des |du )/, '')}</b>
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
