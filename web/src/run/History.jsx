import { useApp } from '../context.js';
import { boxName, REGION_NAMES, ROLE_NAMES } from '../utils.js';

const LABELS = { win: 'Victoire', loss: 'Défaite', invalid: 'Victoire annulée' };

function Line({ p }) {
  const { champ, icon } = useApp();
  return (
    <span className={p.illegal ? 'illegal' : ''}>
      <img src={icon(p.championId)} alt={champ(p.championId).name} />
      <span>{p.riotId.split('#')[0]}
        {Boolean(p.lp) && <><br /><b>+{p.lp} LP{p.estimated && ' (estimé)'}</b></>}
        {p.illegal && <><br />non autorisé</>}
        {p.wrongRole && <><br /><b className="warn">{ROLE_NAMES[p.played] ?? '?'} au lieu de {ROLE_NAMES[p.role]}</b></>}
        {p.died.length > 0 && <><br />† {p.died.map((id) => champ(id).name).join(', ')}</>}
      </span>
    </span>
  );
}

export default function History({ run }) {
  if (!run.history.length) return <p className="muted">Aucune partie pour le moment. Lancez une Flex à 5 !</p>;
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
