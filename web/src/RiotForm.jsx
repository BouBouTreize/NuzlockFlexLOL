import { api } from './api.js';
import { useApp } from './context.js';
import { usePending } from './hooks.js';

export default function RiotForm() {
  const { config, setUser, toast } = useApp();
  const [pending, run] = usePending(toast);
  const submit = (e) => {
    e.preventDefault();
    const element = e.target;
    const form = new FormData(element);
    run(async () => {
      const { user } = await api('/riot/link', { riotId: form.get('riotId'), region: form.get('region') });
      element.reset();
      setUser(user);
    });
  };
  return (
    <form className="stack" onSubmit={submit}>
      <label>Riot ID<input name="riotId" placeholder="Pseudo#TAG" required /></label>
      <label>Région<select name="region">{config.regions.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
      <button className="primary" disabled={pending}>Associer</button>
    </form>
  );
}
