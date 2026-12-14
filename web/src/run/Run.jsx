import { useState } from 'react';
import { useApp } from '../context.js';
import LoadState from '../pages/LoadState.jsx';
import { MODE_NAMES, plural, runType, STATUS } from '../utils.js';
import History from './History.jsx';
import { DraftCard, PlayerCard } from './Players.jsx';
import RunDialog from './RunDialog.jsx';
import Stages from './Stages.jsx';
import { useRun } from './useRun.js';

export default function Run({ id }) {
  const { config } = useApp();
  const { run, error, busy, act } = useRun(id);
  const [modal, setModal] = useState(null);
  if (!run) return <LoadState error={error} />;

  const live = run.status === 'active';
  const draft = run.status === 'draft';
  const solo = run.players.length === 1;
  const checked = run.sync?.checkedAt ? new Date(run.sync.checkedAt).toLocaleTimeString('fr-FR') : '…';
  const button = (action, label, { data, key = action, className } = {}) => (
    <button className={className} disabled={busy === key} onClick={() => act(action, data, key)}>{label}</button>
  );
  const abandon = () => { if (confirm('Abandonner définitivement cette run ?')) act('abandon'); };

  return (
    <>
      <section className="head">
        <div><h1>{run.name}</h1>
          <p className="score"><span className={`status ${run.status}`}>{STATUS[run.status]}</span><span className="status">{runType(run.settings.queue, run.players.length)}</span><span className="status">{MODE_NAMES[run.settings.mode]}</span>{run.settings.bonus && <span className="status">Bonus de performance</span>}<b className="ok">{plural(run.wins, 'victoire')}</b><b className="warn">{plural(run.losses, 'défaite')}</b></p></div>
        <div className="actions">
          {live && <>
            <span className="live"><i className={`dot ${run.sync?.error ? 'off' : ''}`}></i> Suivi en direct, vérifié à {checked}</span>
            {button('refresh', 'Vérifier maintenant')}
          </>}
          {live && !run.shopping && config.demo && <>
            {button('simulate', 'Simuler une victoire', { data: { win: true }, key: 'win' })}
            {button('simulate', 'Simuler une défaite', { data: { win: false }, key: 'loss' })}
          </>}
          {run.shopping && !solo && config.demo && button('autoconfirm', 'Confirmer les équipiers (démo)')}
          {draft && !solo && config.demo && button('autodraft', 'Drafter les équipiers (démo)')}
          {run.canManage && (live || draft) && <button className="danger" disabled={busy === 'abandon'} onClick={abandon}>Abandonner</button>}
        </div>
      </section>
      {live && run.sync?.backup && <p className="banner">La clé Riot principale ne répond pas : le suivi passe par la clé de secours.</p>}
      {run.sync?.error && <p className="banner error">{run.sync.error}</p>}
      {live && run.roles && <p className="banner">Mode difficile : après chaque partie, {solo ? 'attends ton nouveau rôle' : 'attendez les nouveaux rôles'} avant de relancer.</p>}
      {run.shopping && <p className="banner">{solo
        ? 'Huit badges ! Dernière boutique avant le Conseil des 4 : dépense tes PokéDollars puis confirme. Aucune partie ne compte avant.'
        : 'Huit badges ! Dernière boutique avant le Conseil des 4 : dépensez vos PokéDollars puis confirmez. Aucune partie ne compte tant que tout le monde n’a pas confirmé.'}</p>}
      {run.status === 'won' && <p className="banner victory">{solo ? 'Tu as conquis la Ligue !' : 'Vous êtes les Maîtres de la Ligue !'}</p>}
      {run.status === 'lost' && <p className="banner error">Game over. {solo ? 'Tu n’as plus de champion.' : 'Un dresseur n’a plus de champion.'}</p>}
      {draft ? <>
        <h2>Choix des starters</h2>
        <div className={`players ${run.players.length < 5 ? 'few' : ''}`}>{run.players.map((p, i) => <DraftCard key={i} run={run} p={p} i={i} busy={busy} act={act} setModal={setModal} />)}</div>
      </> : <>
        <Stages run={run} />
        <div className={`players ${run.players.length < 5 ? 'few' : ''}`}>{run.players.map((p, i) => <PlayerCard key={i} run={run} p={p} i={i} busy={busy} act={act} setModal={setModal} />)}</div>
        <section className="frame"><h2>Journal de combat</h2><History run={run} /></section>
      </>}
      <RunDialog run={run} modal={modal} setModal={setModal} busy={busy} act={act} />
    </>
  );
}
