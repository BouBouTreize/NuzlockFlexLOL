import { useApp } from '../context.js';
import Money, { PokeDollar } from '../Money.jsx';
import { boxName, portrait, REGION_NAMES, ROLE_NAMES, splash, STARTERS } from '../utils.js';

function ChampionTile({ c }) {
  const { champ, icon } = useApp();
  const { name } = champ(c.id);
  return (
    <figure className={`champ ${c.diedAt ? 'dead' : ''}`} title={`${name}${c.diedAt ? ' (mort)' : ''}`}>
      <span className="pic"><img src={icon(c.id)} alt={name} /></span><figcaption>{name}</figcaption></figure>
  );
}

const tiles = (champions) => champions.map((c) => <ChampionTile key={c.id} c={c} />);

/** Les cartes à choisir d'une roulette ou d'une lootbox ; l'animation joue à leur apparition. */
function Offer({ ids, busy, onPick }) {
  const { champ } = useApp();
  return (
    <div className="roulette">
      {ids.map((id) => (
        <button key={id} className="card" disabled={busy} onClick={() => onPick(id)}>
          <img src={portrait(champ(id))} alt="" /><span>{champ(id).name}</span></button>
      ))}
    </div>
  );
}

/** Bandeau de la carte dresseur : l'illustration du premier champion encore en vie. */
function TrainerHead({ p, mine }) {
  const { champ } = useApp();
  const lead = p.champions.find((c) => !c.diedAt);
  const [name, tag = ''] = p.riotId.split('#');
  return (
    <>
      <header className="trainer">{lead && <img src={splash(champ(lead.id))} alt="" />}
        <h3>{name}<small>#{tag}</small></h3>
        {mine && <span className="you">Toi</span>}</header>
      {!p.registered && <p className="warn">Pas encore inscrit sur le site</p>}
    </>
  );
}

/** Mode facile : le poste se choisit avant la première roulette. */
function RoleChoice({ run, p, busy, act }) {
  const locked = Boolean(p.offer) || p.champions.length > 0;
  if (locked) return null;
  return (
    <div className="role-choice">
      <p>{p.role ? 'Ton rôle (modifiable avant la roulette)' : 'Choisis ton rôle'}</p>
      <div>{Object.entries(ROLE_NAMES).map(([role, name]) => (
        <button key={role} aria-pressed={p.role === role} disabled={busy === 'role' || run.players.some((o) => o !== p && o.role === role)}
          onClick={() => act('role', { role })}>{name}</button>
      ))}</div>
    </div>
  );
}

const ChosenRole = ({ role }) => <p className="role"><small>Rôle choisi</small> {ROLE_NAMES[role] ?? '…'}</p>;

/** Réservé au créateur : confier la place d'un équipier à quelqu'un d'autre. */
function Replace({ run, p, i, busy, act }) {
  if (!run.canManage || i === run.you) return null;
  const key = `replace-${i}`;
  const submit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const riotId = new FormData(form).get('riotId');
    if (!confirm(`Remplacer ${p.riotId} par ${riotId} ? Le nouveau joueur hérite de ses champions et de sa bourse.`)) return;
    const details = form.closest('details');
    if (await act('replace', { seat: i, riotId }, key)) {
      form.reset();
      details.open = false;
    }
  };
  return (
    <details className="replace">
      <summary>Remplacer ce joueur</summary>
      <form className="stack" onSubmit={submit}>
        <label>Riot ID du remplaçant<input name="riotId" placeholder="Pseudo#TAG" required /></label>
        <button disabled={busy === key}>{busy === key ? 'Vérification…' : 'Remplacer'}</button>
      </form>
    </details>
  );
}

export function DraftCard({ run, p, i, busy, act, setModal }) {
  const roleMode = run.settings.mode === 'role';
  const mine = i === run.you;
  const count = p.champions.length;
  // Le tirage sur liste coûte un starter.
  const total = p.wished ? STARTERS - 1 : STARTERS;
  const needsRole = roleMode && !p.role;
  return (
    <article className={`player s${i} ${mine ? 'mine' : ''}`}>
      <TrainerHead p={p} mine={mine} />
      {roleMode && <ChosenRole role={p.role} />}
      {roleMode && mine && <RoleChoice run={run} p={p} busy={busy} act={act} />}
      <div className="team">{tiles(p.champions)}{Array.from({ length: total - count }, (_, n) => <div key={`slot-${n}`} className="slot">?</div>)}</div>
      {count >= total ? <p className="ok">Starters choisis</p>
        : !mine ? <p className="muted">En train de choisir ({count}/{total})</p>
          : p.offer ? <>
            <p>Starter {count + 1} sur {total} : choisis-en un</p>
            <Offer ids={p.offer} busy={busy === 'pick'} onPick={(championId) => act('pick', { championId })} />
          </> : <div className="draft-actions">
            <button className="primary" disabled={busy === 'spin' || needsRole} onClick={() => act('spin')}>Lancer la roulette {count + 1}/{total}</button>
            {!p.wished && count < STARTERS - 1 && <>
              <button disabled={needsRole} onClick={() => setModal({ type: 'wishlist' })}>Choisir 3 champions</button>
              <p className="muted">Tu en reçois un au hasard, mais tu n’auras que {STARTERS - 1} starters.</p>
            </>}
          </div>}
      <Replace run={run} p={p} i={i} busy={busy} act={act} />
    </article>
  );
}

const Price = ({ value }) => <b className="price"><Money value={value} /></b>;

function Shop({ run, p, busy, act, setModal }) {
  const cost = run.settings.boxCost;
  const pick = async (championId) => {
    if (await act('boxpick', { championId })) setModal({ type: 'reveal', championId });
  };
  const confirmShop = () => {
    if (confirm('Confirmer tes achats ? Tu ne pourras plus rien acheter de la run.')) act('confirm');
  };
  return (
    <div className="shop">
      {p.boxOffer ? <>
        <p>{p.boxRegion ? `${boxName(p.boxRegion)} ouverte` : 'Lootbox ouverte, toutes régions'} : garde un champion</p>
        <Offer ids={p.boxOffer} busy={busy === 'boxpick'} onPick={pick} />
      </> : p.freeBoxes.length ? <>
        <button className="gift" disabled={busy === 'box'} onClick={() => act('box')}>{boxName(p.freeBoxes[0])} <b className="price">offerte</b></button>
        {p.freeBoxes.length > 1 && <p className="muted">Ensuite : {p.freeBoxes.slice(1).map((r) => REGION_NAMES[r] ?? 'toutes régions').join(', ')}</p>}
      </> : <button className="primary" disabled={p.wallet < cost || busy === 'box'} onClick={() => act('box')}>Ouvrir une lootbox <Price value={cost} /></button>}
      <button onClick={() => setModal({ type: 'regions' })}>Lootbox d’une région <Price value={run.regionCost} /></button>
      <button disabled={p.wallet < run.directCost} onClick={() => setModal({ type: 'catalog' })}>Champion au choix <Price value={run.directCost} /></button>
      {run.shopping && <button className="primary" disabled={Boolean(p.boxOffer) || p.freeBoxes.length > 0 || busy === 'confirm'} onClick={confirmShop}>Confirmer mes achats</button>}
      {run.shopping && (p.boxOffer || p.freeBoxes.length > 0) && <p className="muted">Ouvre toutes tes lootbox avant de confirmer.</p>}
    </div>
  );
}

export function PlayerCard({ run, p, i, busy, act, setModal }) {
  const mine = i === run.you;
  const alive = p.champions.filter((c) => !c.diedAt);
  const dead = p.champions.filter((c) => c.diedAt);
  return (
    <article className={`player s${i} ${mine ? 'mine' : ''}`}>
      <TrainerHead p={p} mine={mine} />
      {p.accounts.length > 1 && <p className="rank">Comptes : {p.accounts.map((a) => a.riotId.split('#')[0]).join(', ')}</p>}
      {run.status === 'active' && run.roles && <p className="role"><small>Rôle imposé</small> {ROLE_NAMES[run.roles.list[i]]}</p>}
      {run.settings.mode === 'role' && <ChosenRole role={p.role} />}
      {mine ? <p className="wallet"><PokeDollar /> {p.wallet} <small>PokéDollars</small></p> : <p className="muted private">Bourse privée</p>}
      <div className="team">{alive.length ? tiles(alive) : <p className="warn">Plus de champion{mine && ' : ouvre une lootbox !'}</p>}</div>
      {run.shopping && <p className={p.ready ? 'ok' : 'muted'}>{p.ready ? 'Achats confirmés' : 'Fait encore ses achats'}</p>}
      {mine && run.status === 'active' && (run.leagueAt ? <p className="muted">Boutique fermée jusqu’à la fin de la run.</p>
        : !(run.shopping && p.ready) && <Shop run={run} p={p} busy={busy} act={act} setModal={setModal} />)}
      {dead.length > 0 && <details><summary>Cimetière ({dead.length})</summary><div className="team">{tiles(dead)}</div></details>}
      {run.status === 'active' && <Replace run={run} p={p} i={i} busy={busy} act={act} />}
    </article>
  );
}
