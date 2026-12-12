import { useApp } from '../context.js';
import Money from '../Money.jsx';
import { boxName, QUEUE_GAMES, REGION_NAMES, ROLE_NAMES } from '../utils.js';

const LABELS = { win: 'Victoire', loss: 'Défaite', invalid: 'Victoire annulée' };
const RANKS = { best: '★ Meilleur', worst: '▼ Moins bon' };

function Line({ p }) {
  const { champ, icon } = useApp();
  // Les anciennes parties enregistraient le gain sous le nom lp.
  const points = p.points ?? p.lp;
  return (
    <span className={p.illegal ? 'illegal' : ''}>
      <img src={icon(p.championId)} alt={champ(p.championId).name} />
      <span>{p.riotId.split('#')[0]}
        {Boolean(points) && <><br /><b>+<Money value={points} /></b></>}
        {p.rank && <><br /><b className={p.rank === 'best' ? 'ok' : 'warn'}>{RANKS[p.rank]}</b></>}
        {p.score != null && <><br /><small className="muted">Note {Math.round(p.score)}/100</small></>}
        {p.illegal && <><br />non autorisé</>}
        {p.wrongRole && <><br /><b className="warn">{ROLE_NAMES[p.played] ?? '?'} au lieu de {ROLE_NAMES[p.role]}</b></>}
        {p.died.length > 0 && <><br />† {p.died.map((id) => champ(id).name).join(', ')}</>}
      </span>
    </span>
  );
}

export default function History({ run }) {
  if (!run.history.length) return <p className="muted">Aucune partie pour le moment. {run.players.length === 1 ? 'Lance' : 'Lancez'} {QUEUE_GAMES[run.settings.queue]} !</p>;
  return (
    <ul className="history">
      {run.history.map((h) => (
        <li key={h.matchId} className={h.result}>
          <div className="verdict"><b>{LABELS[h.result]}</b> <span>{h.stage}</span>
            {h.freeBox && <b className="ok">Arène terminée : {REGION_NAMES[h.freeBox] ? boxName(h.freeBox).replace('Lootbox', 'lootbox') : 'lootbox'} offerte</b>}
            <small>{new Date(h.end).toLocaleString('fr-FR')}</small></div>
          {h.early && <p className="warn">Partie lancée avant le tirage des rôles.</p>}
          <div className="line">{h.players.map((p, i) => <Line key={i} p={p} />)}</div>
        </li>
      ))}
    </ul>
  );
}
