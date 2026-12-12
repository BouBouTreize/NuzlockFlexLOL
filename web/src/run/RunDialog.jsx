import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context.js';
import Money from '../Money.jsx';
import { byName, ofRegion, plural, portrait, REGION_NAMES, simplify, STARTERS, WISH_SIZE } from '../utils.js';

/** Les champions que tu peux encore obtenir : jamais obtenus par l'équipe, hors ceux de ta lootbox ouverte. */
function useUnowned(run) {
  const { config } = useApp();
  const owned = new Set(run.players.flatMap((p) => p.champions.map((c) => c.id)));
  const me = run.players[run.you];
  for (const id of me.boxOffer ?? []) owned.add(id);
  // Mode facile : seuls les champions de ton rôle sont à ta portée.
  return config.champions.list.filter((c) => !owned.has(c.id) && (run.settings.mode !== 'role' || c.roles.includes(me.role)));
}

function Reveal({ championId }) {
  const { champ } = useApp();
  return <><div className="card reveal"><img src={portrait(champ(championId))} alt="" /><span>{champ(championId).name}</span></div><p>rejoint l’équipe !</p></>;
}

/** Choix de la région d'une lootbox achetée. */
function Regions({ run, setModal }) {
  const left = useUnowned(run);
  const regions = Object.entries(REGION_NAMES)
    .map(([id, name]) => ({ id, name, count: left.filter((c) => c.region === id).length }))
    .sort(byName);
  return (
    <>
      <h2>Lootbox d’une région pour {run.regionCost} PokéDollars</h2>
      <div className="regions">
        {regions.map((r) => (
          <button key={r.id} disabled={!r.count} onClick={() => setModal({ type: 'region', region: r.id })}>
            {r.name}<small>{plural(r.count, 'champion')}</small></button>
        ))}
      </div>
    </>
  );
}

/** Contenu possible d'une lootbox de région, avant de la payer. */
function Region({ run, region, setModal, busy, act }) {
  const { icon } = useApp();
  const list = useUnowned(run).filter((c) => c.region === region).sort(byName);
  const me = run.players[run.you];
  const blocked = me.boxOffer ? 'Choisis d’abord un champion de ta lootbox ouverte.'
    : me.wallet < run.regionCost ? `Il te manque ${run.regionCost - me.wallet} PokéDollars.` : null;
  const open = async () => {
    // Les champions à choisir apparaissent sur ta carte.
    await act('regionbox', { region });
    setModal(null);
  };
  return (
    <>
      <h2>Lootbox {ofRegion(region)}</h2>
      <p>{plural(list.length, 'champion')} possible{list.length > 1 ? 's' : ''} : la lootbox en propose {Math.min(3, list.length)}, tu en gardes un.</p>
      <ul className="catalog contents">{list.map((c) => <li key={c.id}><img src={icon(c.id)} alt="" loading="lazy" /><span>{c.name}</span></li>)}</ul>
      {blocked && <p className="muted">{blocked}</p>}
      <div className="choice">
        <button onClick={() => setModal({ type: 'regions' })}>Retour aux régions</button>
        <button className="primary" disabled={Boolean(blocked) || !list.length || busy === 'regionbox'} onClick={open}>Ouvrir <b className="price"><Money value={run.regionCost} /></b></button>
      </div>
    </>
  );
}

/** Boutique du champion au choix : tout ce que l'équipe n'a jamais obtenu. */
function Catalog({ run, setModal, busy, act }) {
  const { champ, icon } = useApp();
  const [search, setSearch] = useState('');
  const query = simplify(search);
  const list = useUnowned(run).filter((c) => simplify(c.name).includes(query)).sort(byName);
  const buy = async (championId) => {
    if (!confirm(`Acheter ${champ(championId).name} pour ${run.directCost} PokéDollars ?`)) return;
    setModal(await act('buy', { championId }) ? { type: 'reveal', championId } : null);
  };
  return (
    <>
      <h2>Champion au choix pour {run.directCost} PokéDollars</h2>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un champion" aria-label="Rechercher un champion" autoFocus />
      <div className="catalog">
        {list.map((c) => (
          <button key={c.id} disabled={busy === 'buy'} onClick={() => buy(c.id)}>
            <img src={icon(c.id)} alt="" loading="lazy" /><span>{c.name}</span></button>
        ))}
      </div>
    </>
  );
}

/** Trois champions désignés, dont un tiré au sort comme starter. */
function Wishlist({ run, setModal, busy, act }) {
  const { champ, icon } = useApp();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState([]);
  const query = simplify(search);
  const list = useUnowned(run).filter((c) => simplify(c.name).includes(query)).sort(byName);
  const toggle = (id) => setChosen((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));
  const roll = async () => {
    const names = chosen.map((id) => champ(id).name).join(', ');
    if (!confirm(`Tirer au sort parmi ${names} ? Tu n’auras que ${STARTERS - 1} starters au lieu de ${STARTERS}.`)) return;
    const result = await act('wishlist', { championIds: chosen });
    if (result) setModal({ type: 'reveal', championId: result.championId });
  };
  return (
    <>
      <h2>Choisis {WISH_SIZE} champions</h2>
      <p>L’un d’eux sera tiré au sort. En échange, tu auras un starter en moins.</p>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un champion" aria-label="Rechercher un champion" autoFocus />
      <div className="catalog">
        {list.map((c) => (
          <button key={c.id} aria-pressed={chosen.includes(c.id)} disabled={chosen.length >= WISH_SIZE && !chosen.includes(c.id)} onClick={() => toggle(c.id)}>
            <img src={icon(c.id)} alt="" loading="lazy" /><span>{c.name}</span></button>
        ))}
      </div>
      <p>{chosen.length ? chosen.map((id) => champ(id).name).join(', ') : 'Aucun champion choisi'}</p>
      <div className="choice">
        <button className="primary" disabled={chosen.length !== WISH_SIZE || busy === 'wishlist'} onClick={roll}>Tirer au sort ({chosen.length}/{WISH_SIZE})</button>
      </div>
    </>
  );
}

const CONTENT = { reveal: Reveal, regions: Regions, region: Region, catalog: Catalog, wishlist: Wishlist };

export default function RunDialog({ modal, ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (modal && !dialog.open) dialog.showModal();
    if (!modal && dialog.open) dialog.close();
  }, [modal]);
  const Content = modal && CONTENT[modal.type];
  return (
    <dialog ref={ref} className={modal && modal.type !== 'reveal' ? 'wide' : ''} onClose={() => props.setModal(null)}>
      {Content && <Content {...props} {...modal} />}
      <form method="dialog"><button>Fermer</button></form>
    </dialog>
  );
}
