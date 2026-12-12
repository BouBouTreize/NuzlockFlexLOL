import { useApp } from '../context.js';
import { useResource } from '../hooks.js';
import { plural, runType, STATUS } from '../utils.js';
import LoadState from './LoadState.jsx';

function RunCard({ r }) {
  return (
    <li><a href={`#/run/${r.id}`}>
      <span className="runhead"><b>{r.name}</b><span className={`status ${r.status}`}>{STATUS[r.status]}</span></span>
      <span className="score"><b className="ok">{plural(r.wins, 'victoire')}</b><b className="warn">{plural(r.losses, 'défaite')}</b></span>
      <span>{r.status === 'active' && r.stage ? `Prochaine étape : ${r.stage}` : `Lancée le ${new Date(r.createdAt).toLocaleDateString('fr-FR')}`}{r.creator && ' (par toi)'}</span>
      <span>{runType(r.queue, r.players.length)}</span>
      <span className="chips">{r.players.map((p, i) => <span key={i} className={`s${i}`}>{p.split('#')[0]}</span>)}</span>
    </a></li>
  );
}

const Section = ({ title, runs }) => runs.length > 0 && <><h2>{title}</h2><ul className="runs">{runs.map((r) => <RunCard key={r.id} r={r} />)}</ul></>;

export default function MyRuns() {
  const { user } = useApp();
  const { data: runs, error } = useResource('/runs');
  if (!runs) return <LoadState error={error} />;
  const ongoing = runs.filter((r) => r.status === 'active' || r.status === 'draft');
  return (
    <>
      <h1>Mes runs</h1>
      {runs.length ? <>
        <Section title="En cours" runs={ongoing} />
        <Section title="Terminées" runs={runs.filter((r) => !ongoing.includes(r))} />
      </> : (
        <section className="frame narrow"><p>Aucune run pour <b>{user.riots.map((r) => r.riotId).join(', ')}</b>.</p><a className="button primary" href="#/">Lancer une run</a></section>
      )}
    </>
  );
}
