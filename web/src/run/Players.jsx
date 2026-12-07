import { useApp } from '../context.js';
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

export function DraftCard({ run, p, i, busy, act }) {
  const roleMode = run.settings.mode === 'role';
  const mine = i === run.you;
  const count = p.champions.length;
  return (
    <article className={`player s${i} ${mine ? 'mine' : ''}`}>
      <TrainerHead p={p} mine={mine} />
      {roleMode && <ChosenRole role={p.role} />}
      {roleMode && mine && <RoleChoice run={run} p={p} busy={busy} act={act} />}
      <div className="team">{tiles(p.champions)}{Array.from({ length: STARTERS - count }, (_, n) => <div key={`slot-${n}`} className="slot">?</div>)}</div>
      {count >= STARTERS ? <p className="ok">Starters choisis</p>
        : !mine ? <p className="muted">En train de choisir ({count}/3)</p>
          : p.offer ? <>
            <p>Starter {count + 1} sur 3 : choisis-en un</p>
            <Offer ids={p.offer} busy={busy === 'pick'} onPick={(championId) => act('pick', { championId })} />
          </> : <button className="primary" disabled={busy === 'spin' || (roleMode && !p.role)} onClick={() => act('spin')}>Lancer la roulette {count + 1}/3</button>}
    </article>
  );
}

const Price = ({ lp }) => <b className="price">{lp} LP</b>;

function Shop({ run, p, busy, act, setModal }) {
  const cost = run.settings.boxCost;
  const pick = async (championId) => {
    if (await act('boxpick', { championId })) setModal({ type: 'reveal', championId });
  };
  return (
    <div className="shop">
      {p.boxOffer ? <>
        <p>{p.boxRegion ? `${boxName(p.boxRegion)} ouverte` : 'Lootbox ouverte, toutes régions'} : garde un champion</p>
        <Offer ids={p.boxOffer} busy={busy === 'boxpick'} onPick={pick} />
      </> : p.freeBoxes.length ? <>
        <button className="gift" disabled={busy === 'box'} onClick={() => act('box')}>{boxName(p.freeBoxes[0])} <b className="price">offerte</b></button>
        {p.freeBoxes.length > 1 && <p className="muted">Ensuite : {p.freeBoxes.slice(1).map((r) => REGION_NAMES[r] ?? 'toutes régions').join(', ')}</p>}
      </> : <button className="primary" disabled={p.wallet < cost || busy === 'box'} onClick={() => act('box')}>Ouvrir une lootbox <Price lp={cost} /></button>}
      <button onClick={() => setModal({ type: 'regions' })}>Lootbox d’une région <Price lp={run.regionCost} /></button>
      <button disabled={p.wallet < run.directCost} onClick={() => setModal({ type: 'catalog' })}>Champion au choix <Price lp={run.directCost} /></button>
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
      {p.accounts.map((a) => (
        <p key={a.riotId} className="rank">{p.accounts.length > 1 && <><b>{a.riotId.split('#')[0]}</b> : </>}{a.snapshot ? a.snapshot.label : 'Non classé en Flex'}</p>
      ))}
      {run.status === 'active' && run.roles && <p className="role"><small>{run.nextRoles ? 'Rôle suivant' : 'Rôle imposé'}</small> {ROLE_NAMES[(run.nextRoles ?? run.roles).list[i]]}</p>}
      {run.settings.mode === 'role' && <ChosenRole role={p.role} />}
      {mine ? <p className="wallet">{p.wallet} <small>LP</small></p> : <p className="muted private">Bourse privée</p>}
      <div className="team">{alive.length ? tiles(alive) : <p className="warn">Plus de champion{mine && ' : ouvre une lootbox !'}</p>}</div>
      {mine && run.status === 'active' && <Shop run={run} p={p} busy={busy} act={act} setModal={setModal} />}
      {dead.length > 0 && <details><summary>Cimetière ({dead.length})</summary><div className="team">{tiles(dead)}</div></details>}
    </article>
  );
}
