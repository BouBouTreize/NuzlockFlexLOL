import { api } from '../api.js';
import { useApp } from '../context.js';
import { usePending } from '../hooks.js';

export default function Link() {
  const { config, setUser, toast } = useApp();
  const [pending, run] = usePending(toast);
  const submit = (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    run(async () => {
      const { user } = await api('/riot/link', { riotId: form.get('riotId'), region: form.get('region') });
      setUser(user);
    });
  };
  return (
    <section className="frame narrow">
      <h1>Associe ton compte Riot</h1>
      <p className="muted">Un compte Riot ne peut être associé qu’à un seul compte du site.</p>
      <form className="stack" onSubmit={submit}>
        <label>Riot ID<input name="riotId" placeholder="Pseudo#TAG" required /></label>
        <label>Région<select name="region">{config.regions.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
        <button className="primary" disabled={pending}>Associer</button>
      </form>
    </section>
  );
}
