import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../context.js';
import { usePending } from '../hooks.js';

export default function Home() {
  const { user, toast } = useApp();
  const [pending, run] = usePending(toast);
  const [format, setFormat] = useState('team');
  const [game, setGame] = useState('ranked');
  const solo = format === 'solo';
  const duo = format === 'duo';
  const queue = format === 'team' ? 'flex' : game;
  const radio = (name, value, current, set) => ({ type: 'radio', name, value, checked: current === value, onChange: () => set(value) });
  const submit = (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    run(async () => {
      const { id } = await api('/runs', {
        name: form.get('name'),
        queue,
        mode: form.get('mode'),
        winsPerArena: Number(form.get('winsPerArena')),
        bonus: form.get('bonus') === 'on',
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
        <p>{solo ? 'Un Nuzlocke rien que pour toi, suivi sur tes propres parties.' : duo ? 'Ton partenaire crée son compte et associe le Riot ID que tu inscris ici pour jouer sa place.' : 'Chaque équipier crée son compte et associe le Riot ID que tu inscris ici pour jouer sa place.'}</p>
        <form onSubmit={submit}>
          <label>Nom de la run<input name="name" maxLength={40} placeholder="Les Dresseurs" /></label>
          <fieldset className="modes"><legend>Type de run</legend>
            <label><input {...radio('format', 'team', format, setFormat)} /><span><b>Équipe</b>À cinq, en Flex classée.</span></label>
            <label><input {...radio('format', 'duo', format, setFormat)} /><span><b>Duo</b>À deux, avec un partenaire.</span></label>
            <label><input {...radio('format', 'solo', format, setFormat)} /><span><b>Solo</b>Rien que toi.</span></label>
          </fieldset>
          {format !== 'team' && <fieldset className="modes"><legend>Parties</legend>
            <label><input {...radio('game', 'ranked', game, setGame)} /><span><b>Classée</b>En classée Solo/Duo.</span></label>
            <label><input {...radio('game', 'draft', game, setGame)} /><span><b>Draft</b>En draft normale.</span></label>
          </fieldset>}
          <fieldset className="roster"><legend>{solo ? 'Ton compte' : duo ? 'Le duo' : 'L’équipe'}</legend>
            <label className="seat s0"><span>Toi</span>
              <select name="account">{user.riots.map((r) => <option key={r.riotId}>{r.riotId}</option>)}</select></label>
            {!solo && (duo ? [1] : [1, 2, 3, 4]).map((n) => <label key={n} className={`seat s${n}`}><span>{duo ? 'Partenaire' : `Équipier ${n}`}</span><input name="teammate" required placeholder="Pseudo#TAG" /></label>)}
          </fieldset>
          <fieldset className="modes"><legend>Difficulté</legend>
            <label><input type="radio" name="mode" value="role" /><span><b>Facile</b>{solo ? 'Tu choisis ton rôle et n’obtiens' : 'Chacun choisit son rôle et n’obtient'} que des champions de ce rôle.</span></label>
            <label><input type="radio" name="mode" value="easy" defaultChecked /><span><b>Normal</b>Tous les champions, {solo ? 'tu joues le rôle que tu veux' : 'chacun joue le rôle qu’il veut'}.</span></label>
            <label><input type="radio" name="mode" value="hard" /><span><b>Difficile</b>{solo ? 'Ton rôle est tiré' : 'Les rôles sont tirés'} au hasard à chaque partie.</span></label>
          </fieldset>
          <fieldset className="modes"><legend>Option</legend>
            <label><input type="checkbox" name="bonus" /><span><b>Bonus de performance</b>{solo
              ? 'Victoire : 30 PokéDollars si tu es le meilleur de ton équipe, 15 si tu es le moins bon. Défaite : 10 PokéDollars si tu es le meilleur.'
              : duo
                ? 'Comparés aux 5 de l’équipe. Victoire : 30 PokéDollars pour le meilleur, 15 pour le moins bon. Défaite : 10 PokéDollars au meilleur.'
                : 'Victoire : 30 PokéDollars au meilleur joueur, 15 au moins bon. Défaite : 10 PokéDollars au meilleur.'}</span></label>
          </fieldset>
          <div className="row">
            <label>Victoires par arène<input name="winsPerArena" type="number" min="1" max="5" defaultValue="1" /></label>
          </div>
          <button className="primary big" disabled={pending}>{pending ? 'Vérification des comptes…' : 'Commencer l’aventure'}</button>
        </form>
      </section>
      <aside className="rules">
        <h2>Les règles</h2>
        <dl>
          <dt>Starters</dt><dd>Trois{!solo && ' chacun'}, à la roulette. Une fois, à la place de la première ou de la deuxième, tu peux désigner trois champions et en recevoir un au hasard, mais tu n’auras que deux starters.</dd>
          <dt>Victoire</dt><dd>{solo ? 'Tu avances et tu gagnes 20 PokéDollars.' : 'L’équipe avance, et chacun gagne 20 PokéDollars.'}</dd>
          <dt>Bonus de performance</dt><dd>{solo
            ? 'En option : tu es comparé à tes 4 coéquipiers de la partie. Meilleur : 30 PokéDollars, moins bon : 15. En cas de défaite, 10 PokéDollars si tu es le meilleur.'
            : duo
              ? 'En option : vous êtes comparés aux 5 joueurs de votre équipe. Le meilleur gagne 30 PokéDollars et le moins bon 15, si c’est l’un de vous. En cas de défaite, 10 PokéDollars au meilleur.'
              : 'En option : le meilleur joueur gagne 30 PokéDollars et le moins bon 15. En cas de défaite, le meilleur reçoit 10 PokéDollars.'} La note tient compte de la lane, des dégâts, des kills, des assists et des morts.</dd>
          <dt className="bad">Défaite</dt><dd>{solo ? 'Le champion joué meurt pour de bon.' : duo ? 'Les deux champions joués meurent pour de bon.' : 'Les cinq champions joués meurent pour de bon.'}</dd>
          <dt>Lootbox</dt><dd>20 PokéDollars : trois champions jamais obtenus{!solo && ' par l’équipe'}, tu en gardes un.</dd>
          <dt>Arènes et Conseil</dt><dd>À chaque run, 12 régions sont mélangées : 8 deviennent des arènes et les 4 autres forment le Conseil des 4.</dd>
          <dt>Fin d’arène</dt><dd>Une lootbox gratuite{!solo && ' pour chacun'}, avec uniquement des champions de la région conquise.</dd>
          <dt>Dernière boutique</dt><dd>Au 8e badge, {solo ? 'tu dépenses tes PokéDollars restants puis tu confirmes' : 'chacun dépense ses PokéDollars restants puis confirme'}. La boutique ferme ensuite pour de bon, et aucune partie ne compte avant.</dd>
          <dt>La Ligue</dt><dd>Une seule victoire pour chaque membre du Conseil des 4 et pour le Maître, quels que soient les réglages.</dd>
          <dt>Lootbox d’une région</dt><dd>Trois champions de la région de ton choix, pour 1,5 fois le prix d’une lootbox.</dd>
          <dt>Champion au choix</dt><dd>Celui que tu veux, pour 2,5 fois le prix d’une lootbox.</dd>
          {!solo && <><dt>Remplacement</dt><dd>Le créateur de la run peut remplacer un équipier. Le nouveau hérite de ses champions et de sa bourse.</dd></>}
          <dt>Mode facile</dt><dd>{solo ? 'Tu choisis un rôle avant ta draft. Tous tes champions viennent de ce rôle.' : 'Chacun choisit un rôle différent avant sa draft. Tous ses champions viennent de ce rôle.'}</dd>
          <dt>Mode difficile</dt><dd>{solo
            ? 'Un rôle imposé, retiré après chaque partie. Attends le nouveau tirage avant de relancer : sinon, ou avec un mauvais rôle (même en autofill), la victoire est annulée.'
            : 'Un rôle imposé à chacun, retiré après chaque partie. Attendez le nouveau tirage avant de relancer : sinon, ou avec un mauvais rôle, la victoire est annulée.'}</dd>
          <dt className="bad">Triche</dt><dd>Avec un champion non autorisé, la victoire est annulée. En cas de défaite, il meurt quand même.</dd>
          <dt className="bad">Game over</dt><dd>{solo ? 'Sans champion vivant ni de quoi ouvrir une lootbox, la run est finie.' : 'Un joueur sans champion vivant et sans de quoi ouvrir une lootbox met fin à la run.'}</dd>
        </dl>
        <p>{format === 'team' ? 'Seules les parties Flex classées jouées à cinq comptent.' : `Seules les parties jouées ${duo ? 'à deux dans la même équipe, ' : ''}en ${game === 'ranked' ? 'classée Solo/Duo' : 'draft normale'} comptent.`}</p>
      </aside>
    </div>
  );
}
