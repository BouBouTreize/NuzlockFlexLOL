import { useApp } from '../context.js';
import { usePending } from '../hooks.js';
import { api } from '../api.js';
import RiotForm from '../RiotForm.jsx';
import { MAX_RIOT_ACCOUNTS } from '../utils.js';

function Account({ account }) {
  const { setUser, toast } = useApp();
  const [pending, run] = usePending(toast);
  const unlink = () => {
    if (!confirm(`Dissocier ${account.riotId} ? Les parties jouées avec ce compte ne compteront plus.`)) return;
    run(async () => setUser((await api('/riot/unlink', { riotId: account.riotId })).user));
  };
  return (
    <li><span><b>{account.riotId}</b> <small className="muted">{account.region}</small></span>
      <button className="danger" disabled={pending} onClick={unlink}>Dissocier</button></li>
  );
}

export default function Link() {
  const { user } = useApp();
  const { riots } = user;
  return (
    <section className="frame narrow">
      <h1>{riots.length ? 'Mes comptes Riot' : 'Associe ton compte Riot'}</h1>
      <p className="muted">Jusqu’à {MAX_RIOT_ACCOUNTS} comptes : dans tes runs, tu peux jouer avec n’importe lequel de la même région. Un compte Riot ne peut être associé qu’à un seul compte du site.</p>
      {riots.length > 0 && <ul className="riots">{riots.map((r) => <Account key={r.riotId} account={r} />)}</ul>}
      {riots.length < MAX_RIOT_ACCOUNTS && <RiotForm />}
    </section>
  );
}
