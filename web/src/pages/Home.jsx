import { api } from '../api.js';
import { useApp } from '../context.js';
import { usePending } from '../hooks.js';

export default function Home() {
  const { user, toast } = useApp();
  const [pending, run] = usePending(toast);
  const submit = (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    run(async () => {
      const { id } = await api('/runs', {
        name: form.get('name'),
        mode: form.get('mode'),
        winsPerArena: Number(form.get('winsPerArena')),
        boxCost: Number(form.get('boxCost')),
        teammates: form.getAll('teammate'),
        account: form.get('account'),
      });
      location.hash = `#/run/${id}`;
    });
  };
  return (
    <div className="setup">
      <section className="frame">
        <h1>Lancer une run</h1>
        <p>Chaque équipier crée son compte et associe le Riot ID que tu inscris ici pour jouer sa place.</p>
        <form onSubmit={submit}>
          <label>Nom de la run<input name="name" maxLength={40} placeholder="Les Dresseurs" /></label>
          <fieldset className="roster"><legend>L’équipe</legend>
            <label className="seat s0"><span>Toi</span>
              <select name="account">{user.riots.map((r) => <option key={r.riotId}>{r.riotId}</option>)}</select></label>
            {[1, 2, 3, 4].map((n) => <label key={n} className={`seat s${n}`}><span>Équipier {n}</span><input name="teammate" required placeholder="Pseudo#TAG" /></label>)}
          </fieldset>
          <fieldset className="modes"><legend>Difficulté</legend>
            <label><input type="radio" name="mode" value="role" /><span><b>Facile</b>Chacun choisit son rôle et n’obtient que des champions de ce rôle.</span></label>
            <label><input type="radio" name="mode" value="easy" defaultChecked /><span><b>Normal</b>Tous les champions, chacun joue le rôle qu’il veut.</span></label>
            <label><input type="radio" name="mode" value="hard" /><span><b>Difficile</b>Les rôles sont tirés au hasard à chaque partie.</span></label>
          </fieldset>
          <div className="row">
            <label>Victoires par arène<input name="winsPerArena" type="number" min="1" max="5" defaultValue="1" /></label>
            <label>Prix d’une lootbox en LP<input name="boxCost" type="number" min="10" max="500" defaultValue="20" /></label>
          </div>
          <button className="primary big" disabled={pending}>{pending ? 'Vérification des comptes…' : 'Commencer l’aventure'}</button>
        </form>
      </section>
      <aside className="rules">
        <h2>Les règles</h2>
        <dl>
          <dt>Victoire</dt><dd>L’équipe avance, et chacun empoche les LP qu’il vient de gagner.</dd>
          <dt className="bad">Défaite</dt><dd>Les cinq champions joués meurent pour de bon.</dd>
          <dt>Lootbox</dt><dd>Trois champions jamais obtenus par l’équipe, tu en gardes un.</dd>
          <dt>Arènes</dt><dd>Leur ordre est tiré au hasard à chaque run.</dd>
          <dt>Fin d’arène</dt><dd>Une lootbox gratuite pour chacun, avec uniquement des champions de la région conquise.</dd>
          <dt>Lootbox d’une région</dt><dd>Trois champions de la région de ton choix, pour 1,5 fois le prix d’une lootbox.</dd>
          <dt>Champion au choix</dt><dd>Celui que tu veux, pour 2,5 fois le prix d’une lootbox.</dd>
          <dt>Mode facile</dt><dd>Chacun choisit un rôle différent avant sa draft. Tous ses champions viennent de ce rôle.</dd>
          <dt>Mode difficile</dt><dd>Un rôle imposé à chacun, retiré après chaque partie. Attendez le nouveau tirage avant de relancer : sinon, ou avec un mauvais rôle, la victoire est annulée.</dd>
          <dt className="bad">Triche</dt><dd>Avec un champion non autorisé, la victoire est annulée. En cas de défaite, il meurt quand même.</dd>
          <dt className="bad">Game over</dt><dd>Un joueur sans champion vivant et sans de quoi ouvrir une lootbox met fin à la run.</dd>
        </dl>
        <p>Seules les parties Flex classées jouées à cinq comptent.</p>
      </aside>
    </div>
  );
}
