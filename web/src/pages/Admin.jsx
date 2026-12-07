import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../context.js';
import { usePending, useResource } from '../hooks.js';
import { plural, simplify } from '../utils.js';
import LoadState from './LoadState.jsx';

function Account({ u, hidden, onDone }) {
  const { setUser, toast } = useApp();
  const [pending, run] = usePending(toast);
  const act = (action) => {
    const question = action === 'delete'
      ? `Supprimer définitivement le compte « ${u.username} » ? Ses runs sont conservées.`
      : `Dissocier tous les comptes Riot de « ${u.username} » ?`;
    if (!confirm(question)) return;
    run(async () => {
      await api(`/admin/users/${u.id}/${action}`, {});
      // Dissocier son propre compte change aussi l'en-tête.
      setUser((await api('/config')).user);
      await onDone();
    });
  };
  return (
    <tr hidden={hidden}>
      <td><b>{u.username}</b>{u.you && <> <span className="status">Toi</span></>}{u.admin && <> <span className="status active">Admin</span></>}</td>
      <td>{u.riots.length ? u.riots.map((r) => <div key={r.riotId}>{r.riotId} <small className="muted">{r.region}</small></div>) : <span className="muted">Aucun</span>}</td>
      <td>{u.runs}</td>
      <td><div className="actions">
        {u.riots.length > 0 && <button disabled={pending} onClick={() => act('unlink')}>Dissocier</button>}
        {!u.you && <button className="danger" disabled={pending} onClick={() => act('delete')}>Supprimer</button>}
      </div></td>
    </tr>
  );
}

export default function Admin() {
  const { data: users, error, reload } = useResource('/admin/users');
  const [search, setSearch] = useState('');
  if (!users) return <LoadState error={error} />;
  const query = simplify(search);
  return (
    <section className="frame">
      <h1>Administration</h1>
      <p>{plural(users.length, 'compte')}</p>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un identifiant ou un Riot ID" aria-label="Rechercher un compte" />
      <div className="scroll"><table className="accounts">
        <thead><tr><th>Identifiant</th><th>Riot ID</th><th>Runs</th><th>Actions</th></tr></thead>
        <tbody>{users.map((u) => <Account key={u.id} u={u} onDone={reload} hidden={!simplify(`${u.username} ${u.riots.map((r) => r.riotId).join(' ')}`).includes(query)} />)}</tbody>
      </table></div>
    </section>
  );
}
