const app = document.querySelector('#app');
const STARTERS = 3;
let config;
let champions;
let timer;
const REFRESH_MS = 10_000;
let run;

// ---------- Mode nuit ----------

const themeButton = document.querySelector('#theme');
function showTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.textContent = theme === 'dark' ? '☀ Mode jour' : '☾ Mode nuit';
}
showTheme(document.documentElement.dataset.theme);
themeButton.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  showTheme(theme);
  try { localStorage.setItem('theme', theme); } catch { /* stockage bloqué : le choix vaut pour cette visite */ }
});

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function api(path, data) {
  const res = await fetch(`/api${path}`, data && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (res.status === 401 && config?.user) {
    // Session expirée : retour à l'écran de connexion.
    setUser(null);
    route();
  }
  if (!res.ok) throw new Error(json.error);
  return json;
}

let toastTimer;
function toast(message) {
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

const champ = (id) => champions.get(id) ?? { name: '?', slug: null };
const icon = (id) => {
  const c = champ(id);
  return c.slug ? `https://ddragon.leagueoflegends.com/cdn/${config.champions.version}/img/champion/${c.slug}.png` : '';
};
const portrait = (id) => `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${champ(id).slug}_0.jpg`;
const splash = (id) => `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${champ(id).slug}_0.jpg`;

const REGION_NAMES = {
  demacia: 'Demacia', bilgewater: 'Bilgewater', piltover: 'Piltover', ionia: 'Ionia',
  zaun: 'Zaun', 'mount-targon': 'Targon', freljord: 'Freljord', noxus: 'Noxus',
  // Sans arène : ces régions ne servent qu'aux lootbox achetées.
  shurima: 'Shurima', 'shadow-isles': 'Îles Obscures', void: 'Néant', ixtal: 'Ixtal', 'bandle-city': 'Bandle',
  // Tous les champions sans région attitrée.
  runeterra: 'Runeterra',
};
const OF_REGION = { 'shadow-isles': 'des Îles Obscures', void: 'du Néant' };
const ofRegion = (region) => OF_REGION[region] ?? `${/^[aeiou]/i.test(REGION_NAMES[region]) ? 'd’' : 'de '}${REGION_NAMES[region]}`;
const boxName = (region) => (region ? `Lootbox ${ofRegion(region)}` : 'Lootbox gratuite');

// Les huit badges, dans l'ordre de REGION_NAMES : une couleur et une forme par région.
const BADGES = [
  ['#a3a8b8', 'M16 4h16l12 12v16L32 44H16L4 32V16z'],
  ['#3d8be0', 'M24 3C33 17 40 24 40 31a16 14 0 0 1-32 0C8 24 15 17 24 3z'],
  ['#f4b932', 'M24 2l6 12 14-2-8 12 8 12-14-2-6 12-6-12-14 2 8-12-8-12 14 2z'],
  ['#e0679f', 'M24 4a9 9 0 0 1 9 11 9 9 0 0 1 0 18 9 9 0 0 1-18 0 9 9 0 0 1 0-18 9 9 0 0 1 9-11z'],
  ['#45c29a', 'M24 43L7 26C0 18 5 7 14 7c5 0 8 3 10 6 2-3 5-6 10-6 9 0 14 11 7 19z'],
  ['#9a6ad6', 'M24 3l19 15-7 25H12L5 18z'],
  ['#ee6a35', 'M25 3c2 10 15 14 15 27a16 15 0 0 1-32 0c0-6 3-10 7-13 0 4 2 6 4 7 0-8 1-15 6-21z'],
  ['#5da64a', 'M42 6c2 24-10 38-26 36L6 44l2-10C6 18 20 4 42 6z'],
];

function badge(region, earned) {
  const [color, path] = BADGES[Math.max(0, Object.keys(REGION_NAMES).indexOf(region))];
  return `<svg viewBox="0 0 48 48" aria-hidden="true">${earned
    ? `<path d="${path}" fill="${color}" stroke="#fff" stroke-width="2"/><path d="${path}" fill="#fff" opacity=".35" transform="translate(11 8) scale(.42)"/>`
    : `<path d="${path}" fill="#0003" stroke="${color}" stroke-width="1.5" stroke-dasharray="3 3" opacity=".6"/>`}</svg>`;
}

const ROLE_NAMES = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };

const STATUS = { draft: 'Draft des starters', active: 'En cours', won: 'Ligue remportée', lost: 'Run perdue', abandoned: 'Abandonnée' };

// ---------- Compte ----------

function setUser(user) {
  config.user = user;
  const box = document.querySelector('#account');
  box.hidden = !user;
  document.querySelector('#unlink').hidden = !user?.riot;
  for (const link of document.querySelectorAll('#account a')) link.hidden = !user?.riot;
  document.querySelector('#admin-link').hidden = !user?.admin;
  document.querySelector('#who').innerHTML = user
    ? `<b>${esc(user.username)}</b>${user.riot ? `<small>${esc(user.riot.riotId)}</small>` : ''}` : '';
}

/** Envoie un formulaire en bloquant son bouton le temps de la réponse. */
function onSubmit(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.submitter ?? form.querySelector('button');
    button.disabled = true;
    try {
      await handler(new FormData(form), button);
    } catch (err) {
      toast(err.message);
      button.disabled = false;
    }
  });
}

/** Une équipe tirée au hasard, avec un champion tombé : le principe du jeu en une image. */
function fallenParty() {
  const pool = [...config.champions.list];
  const party = Array.from({ length: 5 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return `<div class="party" aria-hidden="true">${party.map((c, i) => `<figure class="${i === 3 ? 'dead' : ''}"><img src="${portrait(c.id)}" alt=""></figure>`).join('')}</div>`;
}

function authPage() {
  app.innerHTML = `<div class="auth">
    <section class="pitch">
      <h1>Perdez la partie, enterrez vos champions.</h1>
      <p>Un Nuzlocke à cinq en Flex classée. Huit arènes, une Ligue, et aucune résurrection.</p>
      ${fallenParty()}
    </section>
    <section class="frame gate">
      <div class="tabs">
        <button type="button" data-tab="login" aria-pressed="true">Connexion</button>
        <button type="button" data-tab="register" aria-pressed="false">Créer un compte</button>
      </div>
      <form id="login" class="stack">
        <label>Identifiant<input name="username" autocomplete="username" required></label>
        <label>Mot de passe<input name="password" type="password" autocomplete="current-password" required></label>
        <button class="primary">Se connecter</button>
      </form>
      <form id="register" class="stack" hidden>
        <label>Identifiant<input name="username" autocomplete="username" minlength="3" maxlength="20" pattern="[A-Za-z0-9_\\-]+" required></label>
        <label>Mot de passe (8 caractères minimum)<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="200" required></label>
        <button class="primary">Créer mon compte</button>
      </form>
    </section></div>`;
  for (const tab of app.querySelectorAll('[data-tab]')) {
    tab.addEventListener('click', () => {
      for (const other of app.querySelectorAll('[data-tab]')) other.setAttribute('aria-pressed', other === tab);
      for (const form of app.querySelectorAll('.gate form')) form.hidden = form.id !== tab.dataset.tab;
    });
  }
  for (const name of ['login', 'register']) {
    onSubmit(app.querySelector(`#${name}`), async (form) => {
      const { user } = await api(`/${name}`, { username: form.get('username'), password: form.get('password') });
      setUser(user);
      await route();
    });
  }
}

function linkPage() {
  app.innerHTML = `<section class="frame narrow"><h1>Associe ton compte Riot</h1>
    <p class="muted">Un compte Riot ne peut être associé qu’à un seul compte du site.</p>
    <form class="stack">
      <label>Riot ID<input name="riotId" placeholder="Pseudo#TAG" required></label>
      <label>Région<select name="region">${config.regions.map((r) => `<option value="${r.id}">${r.label}</option>`).join('')}</select></label>
      <button class="primary">Associer</button>
    </form></section>`;
  onSubmit(app.querySelector('form'), async (form) => {
    const { user } = await api('/riot/link', { riotId: form.get('riotId'), region: form.get('region') });
    setUser(user);
    await route();
  });
}

// ---------- Accueil ----------

function home() {
  app.innerHTML = `<div class="setup">
    <section class="frame">
      <h1>Lancer une run</h1>
      <p>Chaque équipier crée son compte et associe le Riot ID que tu inscris ici pour jouer sa place.</p>
      <form id="create">
        <label>Nom de la run<input name="name" maxlength="40" placeholder="Les Dresseurs"></label>
        <fieldset class="roster"><legend>L’équipe</legend>
          <label class="seat s0"><span>Toi</span><input value="${esc(config.user.riot.riotId)}" disabled></label>
          ${[1, 2, 3, 4].map((n) => `<label class="seat s${n}"><span>Équipier ${n}</span><input name="teammate" required placeholder="Pseudo#TAG"></label>`).join('')}
        </fieldset>
        <fieldset class="modes"><legend>Difficulté</legend>
          <label><input type="radio" name="mode" value="easy" checked><span><b>Facile</b>Chacun joue le rôle qu’il veut.</span></label>
          <label><input type="radio" name="mode" value="hard"><span><b>Difficile</b>Les rôles sont tirés au hasard à chaque partie.</span></label>
        </fieldset>
        <div class="row">
          <label>Victoires par arène<input name="winsPerArena" type="number" min="1" max="5" value="1"></label>
          <label>Prix d’une lootbox en LP<input name="boxCost" type="number" min="10" max="500" value="50"></label>
        </div>
        <button class="primary big">Commencer l’aventure</button>
      </form>
    </section>
    <aside class="rules">
      <h2>Les règles</h2>
      <dl>
        <dt>Victoire</dt><dd>L’équipe avance, et chacun empoche les LP qu’il vient de gagner.</dd>
        <dt class="bad">Défaite</dt><dd>Les cinq champions joués meurent pour de bon.</dd>
        <dt>Lootbox</dt><dd>Trois champions jamais obtenus par l’équipe, tu en gardes un.</dd>
        <dt>Arènes</dt><dd>Leur ordre est tiré au hasard à chaque run.</dd>
        <dt>Fin d’arène</dt><dd>Une lootbox gratuite pour chacun, avec uniquement des champions de la région conquise.</dd>
        <dt>Lootbox d’une région</dt><dd>Trois champions de la région de ton choix, pour 1,5 fois le prix d’une lootbox.</dd>
        <dt>Champion au choix</dt><dd>Celui que tu veux, pour 2,5 fois le prix d’une lootbox.</dd>
        <dt>Mode difficile</dt><dd>Un rôle imposé à chacun, retiré après chaque partie. Attendez le nouveau tirage avant de relancer : sinon, ou avec un mauvais rôle, la victoire est annulée.</dd>
        <dt class="bad">Triche</dt><dd>Avec un champion non autorisé, la victoire est annulée. En cas de défaite, il meurt quand même.</dd>
        <dt class="bad">Game over</dt><dd>Un joueur sans champion vivant et sans de quoi ouvrir une lootbox met fin à la run.</dd>
      </dl>
      <p>Seules les parties Flex classées jouées à cinq comptent.</p>
    </aside></div>`;

  app.querySelector('#create').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const button = e.target.querySelector('button');
    button.disabled = true;
    button.textContent = 'Vérification des comptes…';
    try {
      const { id } = await api('/runs', {
        name: form.get('name'),
        mode: form.get('mode'),
        winsPerArena: Number(form.get('winsPerArena')),
        boxCost: Number(form.get('boxCost')),
        teammates: form.getAll('teammate'),
      });
      location.hash = `#/run/${id}`;
    } catch (err) {
      toast(err.message);
      button.disabled = false;
      button.textContent = 'Commencer l’aventure';
    }
  });
}

// ---------- Mes runs ----------

async function myRuns() {
  const runs = await api('/runs');
  if (location.hash !== '#/runs') return;
  const card = (r) => `<li><a href="#/run/${r.id}">
    <span class="runhead"><b>${esc(r.name)}</b><span class="status ${r.status}">${STATUS[r.status]}</span></span>
    <span class="score"><b class="ok">${plural(r.wins, 'victoire')}</b><b class="warn">${plural(r.losses, 'défaite')}</b></span>
    <span>${r.status === 'active' && r.stage ? `Prochaine étape : ${esc(r.stage)}` : `Lancée le ${new Date(r.createdAt).toLocaleDateString('fr-FR')}`}${r.creator ? ' (par toi)' : ''}</span>
    <span class="chips">${r.players.map((p, i) => `<span class="s${i}">${esc(p.split('#')[0])}</span>`).join('')}</span></a></li>`;
  const section = (title, list) => (list.length ? `<h2>${title}</h2><ul class="runs">${list.map(card).join('')}</ul>` : '');
  const ongoing = runs.filter((r) => r.status === 'active' || r.status === 'draft');
  app.innerHTML = `<h1>Mes runs</h1>${runs.length
    ? section('En cours', ongoing) + section('Terminées', runs.filter((r) => !ongoing.includes(r)))
    : `<section class="frame narrow"><p>Aucune run pour <b>${esc(config.user.riot.riotId)}</b>.</p><a class="button primary" href="#/">Lancer une run</a></section>`}`;
}

// ---------- Administration ----------

async function adminPage() {
  const users = await api('/admin/users');
  if (location.hash !== '#/admin') return;
  const row = (u) => `<tr data-name="${esc(simplify(`${u.username} ${u.riot?.riotId ?? ''}`))}">
    <td><b>${esc(u.username)}</b>${u.you ? ' <span class="status">Toi</span>' : ''}${u.admin ? ' <span class="status active">Admin</span>' : ''}</td>
    <td>${u.riot ? `${esc(u.riot.riotId)} <small class="muted">${esc(u.riot.region)}</small>` : '<span class="muted">Aucun</span>'}</td>
    <td>${u.runs}</td>
    <td><div class="actions">
      ${u.riot ? `<button data-admin="unlink" data-id="${u.id}" data-username="${esc(u.username)}">Dissocier</button>` : ''}
      ${u.you ? '' : `<button class="danger" data-admin="delete" data-id="${u.id}" data-username="${esc(u.username)}">Supprimer</button>`}
    </div></td></tr>`;
  app.innerHTML = `<section class="frame"><h1>Administration</h1>
    <p>${plural(users.length, 'compte')}</p>
    <input type="search" id="user-search" placeholder="Rechercher un identifiant ou un Riot ID" aria-label="Rechercher un compte">
    <div class="scroll"><table class="accounts">
      <thead><tr><th>Identifiant</th><th>Riot ID</th><th>Runs</th><th>Actions</th></tr></thead>
      <tbody>${users.map(row).join('')}</tbody></table></div></section>`;
  app.querySelector('#user-search').addEventListener('input', (e) => {
    const query = simplify(e.target.value);
    for (const tr of app.querySelectorAll('tbody tr')) tr.hidden = !tr.dataset.name.includes(query);
  });
}

app.addEventListener('click', async (e) => {
  const button = e.target.closest('button[data-admin]');
  if (!button) return;
  const { admin: action, id, username } = button.dataset;
  const question = action === 'delete'
    ? `Supprimer définitivement le compte « ${username} » ? Ses runs sont conservées.`
    : `Dissocier le Riot ID de « ${username} » ? Il n’aura plus accès à ses runs tant qu’il ne l’aura pas réassocié.`;
  if (!confirm(question)) return;
  button.disabled = true;
  try {
    await api(`/admin/users/${id}/${action}`, {});
    // Dissocier son propre compte change aussi l'en-tête.
    const { user } = await api('/config');
    setUser(user);
    await route();
  } catch (err) {
    toast(err.message);
    button.disabled = false;
  }
});

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

// ---------- Run ----------

function championTile(c) {
  const name = esc(champ(c.id).name);
  return `<figure class="champ ${c.diedAt ? 'dead' : ''}" title="${name}${c.diedAt ? ' (mort)' : ''}">
    <span class="pic"><img src="${icon(c.id)}" alt="${name}"></span><figcaption>${name}</figcaption></figure>`;
}

/** Bandeau de la carte dresseur : l'illustration du premier champion encore en vie. */
function trainerHead(p, i) {
  const lead = p.champions.find((c) => !c.diedAt);
  return `<header class="trainer">${lead ? `<img src="${splash(lead.id)}" alt="">` : ''}
    <h3>${esc(p.riotId.split('#')[0])}<small>#${esc(p.riotId.split('#')[1] ?? '')}</small></h3>
    ${i === run.you ? '<span class="you">Toi</span>' : ''}</header>
    ${p.registered ? '' : '<p class="warn">Pas encore inscrit sur le site</p>'}`;
}

const card = (id, action) => `<button class="card" data-action="${action}" data-champion="${id}">
  <img src="${portrait(id)}" alt=""><span>${esc(champ(id).name)}</span></button>`;

function draftCard(p, i) {
  const done = p.champions.length >= STARTERS;
  const mine = i === run.you;
  return `<article class="player s${i} ${mine ? 'mine' : ''}">
    ${trainerHead(p, i)}
    <div class="team">${p.champions.map(championTile).join('')}${'<div class="slot">?</div>'.repeat(STARTERS - p.champions.length)}</div>
    ${done ? '<p class="ok">Starters choisis</p>'
    : !mine ? `<p class="muted">En train de choisir (${p.champions.length}/3)</p>`
    : p.offer ? `<p>Starter ${p.champions.length + 1} sur 3 : choisis-en un</p>
      <div class="roulette">${p.offer.map((id) => card(id, 'pick')).join('')}</div>`
    : `<button class="primary" data-action="spin">Lancer la roulette ${p.champions.length + 1}/3</button>`}
  </article>`;
}

let animatedBox = '';

function shop(p, cost) {
  const key = `${run.id}:${p.boxOffer}`;
  // La page se redessine à chaque vérification : l'animation ne joue qu'à l'ouverture.
  const seen = animatedBox === key;
  if (p.boxOffer) setTimeout(() => { animatedBox = key; }, 1000);
  const price = (n) => `<b class="price">${n} LP</b>`;
  return `<div class="shop">
    ${p.boxOffer ? `<p>${p.boxRegion ? `${boxName(p.boxRegion)} ouverte` : 'Lootbox ouverte, toutes régions'} : garde un champion</p>
      <div class="roulette ${seen ? 'seen' : ''}">${p.boxOffer.map((id) => card(id, 'boxpick')).join('')}</div>`
    : p.freeBoxes.length ? `<button class="gift" data-action="box">${boxName(p.freeBoxes[0])} <b class="price">offerte</b></button>
      ${p.freeBoxes.length > 1 ? `<p class="muted">Ensuite : ${p.freeBoxes.slice(1).map((r) => REGION_NAMES[r] ?? 'toutes régions').join(', ')}</p>` : ''}`
    : `<button class="primary" data-action="box" ${p.wallet < cost ? 'disabled' : ''}>Ouvrir une lootbox ${price(cost)}</button>`}
    <button data-action="regions">Lootbox d’une région ${price(run.regionCost)}</button>
    <button data-action="catalog" ${p.wallet < run.directCost ? 'disabled' : ''}>Champion au choix ${price(run.directCost)}</button>
  </div>`;
}

function playerCard(p, i) {
  const alive = p.champions.filter((c) => !c.diedAt);
  const dead = p.champions.filter((c) => c.diedAt);
  const cost = run.settings.boxCost;
  const mine = i === run.you;
  return `<article class="player s${i} ${mine ? 'mine' : ''}">
    ${trainerHead(p, i)}
    <p class="rank">${p.snapshot ? esc(p.snapshot.label) : 'Non classé en Flex'}</p>
    ${run.status === 'active' && run.roles ? `<p class="role"><small>${run.nextRoles ? 'Rôle suivant' : 'Rôle imposé'}</small> ${ROLE_NAMES[(run.nextRoles ?? run.roles).list[i]]}</p>` : ''}
    ${mine ? `<p class="wallet">${p.wallet} <small>LP</small></p>` : '<p class="muted private">Bourse privée</p>'}
    <div class="team">${alive.map(championTile).join('') || `<p class="warn">Plus de champion${mine ? ' : ouvre une lootbox !' : ''}</p>`}</div>
    ${mine && run.status === 'active' ? shop(p, cost) : ''}
    ${dead.length ? `<details data-key="dead-${i}"><summary>Cimetière (${dead.length})</summary><div class="team">${dead.map(championTile).join('')}</div></details>` : ''}
  </article>`;
}

/** L'écrin à badges : les huit arènes, puis la Ligue. */
function stages() {
  let before = 0;
  const items = run.stages.map((s, i) => {
    const done = i < run.stageIndex;
    const current = i === run.stageIndex && run.status === 'active';
    const progress = Math.max(0, Math.min(s.wins, run.wins - before));
    before += s.wins;
    const arena = s.type === 'arena';
    const [prefix, place] = s.name.includes(' : ') ? s.name.split(' : ') : ['', s.name];
    return `<li class="${done ? 'done' : ''} ${current ? 'current' : ''}" ${current ? 'aria-current="step"' : ''}>
      ${arena ? badge(s.region, done) : `<span class="trophy">${prefix ? i - 7 : '♛'}</span>`}
      <b>${esc(place.replace(/^Arène (de |d’)/, ''))}</b>
      <small>${done ? esc(s.badge ?? 'Vaincu') : current ? `${progress}/${plural(s.wins, 'victoire')}` : 'À conquérir'}</small></li>`;
  });
  const earned = Math.min(run.stageIndex, 8);
  return `<section class="case">
    <h2>Arènes <small>${earned} badge${earned > 1 ? 's' : ''} sur 8</small></h2>
    <ol class="badges">${items.slice(0, 8).join('')}</ol>
    <h2>La Ligue <small>Conseil des 4, puis le Maître</small></h2>
    <ol class="badges league">${items.slice(8).join('')}</ol>
  </section>`;
}

function history() {
  if (!run.history.length) return '<p class="muted">Aucune partie pour le moment. Lancez une Flex à 5 !</p>';
  const label = { win: 'Victoire', loss: 'Défaite', invalid: 'Victoire annulée' };
  return `<ul class="history">${run.history.map((h) => `<li class="${h.result}">
    <div class="verdict"><b>${label[h.result]}</b> <span>${esc(h.stage)}</span>${h.freeBox ? ` <b class="ok">Arène terminée : ${REGION_NAMES[h.freeBox] ? boxName(h.freeBox).replace('Lootbox', 'lootbox') : 'lootbox'} offerte</b>` : ''} <small>${new Date(h.end).toLocaleString('fr-FR')}</small></div>
    ${h.early ? '<p class="warn">Partie lancée avant le tirage des rôles.</p>' : ''}
    <div class="line">${h.players.map((p) => `<span class="${p.illegal ? 'illegal' : ''}">
      <img src="${icon(p.championId)}" alt="${esc(champ(p.championId).name)}">
      <span>${esc(p.riotId.split('#')[0])}${p.lp ? `<br><b>+${p.lp} LP${p.estimated ? ' (estimé)' : ''}</b>` : ''}
      ${p.illegal ? '<br>non autorisé' : ''}${p.wrongRole ? `<br><b class="warn">${ROLE_NAMES[p.played] ?? '?'} au lieu de ${ROLE_NAMES[p.role]}</b>` : ''}${p.died.length ? `<br>† ${p.died.map((id) => esc(champ(id).name)).join(', ')}` : ''}</span></span>`).join('')}</div></li>`).join('')}</ul>`;
}

function renderRun() {
  const open = [...app.querySelectorAll('details[open]')].map((d) => d.dataset.key);
  const live = run.status === 'active';
  const checked = run.sync?.checkedAt ? new Date(run.sync.checkedAt).toLocaleTimeString('fr-FR') : '…';
  app.innerHTML = `
    <section class="head">
      <div><h1>${esc(run.name)}</h1>
        <p class="score"><span class="status ${run.status}">${STATUS[run.status]}</span><span class="status">${run.settings.mode === 'hard' ? 'Difficile' : 'Facile'}</span><b class="ok">${plural(run.wins, 'victoire')}</b><b class="warn">${plural(run.losses, 'défaite')}</b></p></div>
      <div class="actions">
        ${live ? `<span class="live"><i class="dot ${run.sync?.error ? 'off' : ''}"></i> Suivi en direct, vérifié à ${checked}</span>
          <button data-action="refresh">Vérifier maintenant</button>` : ''}
        ${live && config.demo ? '<button data-action="win">Simuler une victoire</button><button data-action="loss">Simuler une défaite</button>' : ''}
        ${run.status === 'draft' && config.demo ? '<button data-action="autodraft">Drafter les équipiers (démo)</button>' : ''}
        ${run.canManage && (live || run.status === 'draft') ? '<button class="danger" data-action="abandon">Abandonner</button>' : ''}
      </div>
    </section>
    ${live && run.sync?.backup ? '<p class="banner">La clé Riot principale ne répond pas : le suivi passe par la clé de secours.</p>' : ''}
    ${run.sync?.error ? `<p class="banner error">${esc(run.sync.error)}</p>` : ''}
    ${run.pending ? `<p class="banner">${run.pending.win === true ? 'Victoire détectée' : run.pending.win === false ? 'Défaite détectée' : 'Partie détectée'} : en attente de la mise à jour des LP chez Riot…</p>` : ''}
    ${live && run.roles ? `<p class="banner">${run.nextRoles ? 'Les rôles de la partie suivante sont tirés : vous pouvez les préparer.' : 'Mode difficile : après chaque partie, attendez les nouveaux rôles avant de relancer.'}</p>` : ''}
    ${run.status === 'won' ? '<p class="banner victory">Vous êtes les Maîtres de la Ligue !</p>' : ''}
    ${run.status === 'lost' ? '<p class="banner error">Game over. Un dresseur n’a plus de champion.</p>' : ''}
    ${run.status === 'draft'
    ? `<h2>Choix des starters</h2><div class="players">${run.players.map(draftCard).join('')}</div>`
    : `${stages()}<div class="players">${run.players.map(playerCard).join('')}</div>
       <section class="frame"><h2>Journal de combat</h2>${history()}</section>`}`;
  for (const key of open) app.querySelector(`details[data-key="${key}"]`)?.setAttribute('open', '');
}

app.addEventListener('click', async (e) => {
  const button = e.target.closest('button[data-action]');
  if (!button || !run) return;
  const { action } = button.dataset;
  if (action === 'catalog') return showCatalog();
  if (action === 'regions') return showRegions();
  if (action === 'abandon' && !confirm('Abandonner définitivement cette run ?')) return;
  button.disabled = true;
  const id = run.id;
  try {
    const payload = {
      spin: ['spin', {}],
      pick: ['pick', { championId: Number(button.dataset.champion) }],
      box: ['box', {}],
      boxpick: ['boxpick', { championId: Number(button.dataset.champion) }],
      autodraft: ['autodraft', {}],
      abandon: ['abandon', {}],
      refresh: ['refresh', {}],
      win: ['simulate', { win: true }],
      loss: ['simulate', { win: false }],
    }[action];
    const result = await api(`/runs/${id}/${payload[0]}`, payload[1]);
    if (run?.id !== id) return;
    run = result.run;
    renderRun();
    if (action === 'boxpick') showReveal(Number(button.dataset.champion));
  } catch (err) {
    toast(err.message);
    button.disabled = false;
  }
});

const dialog = document.querySelector('#box-dialog');
const dialogContent = document.querySelector('#box-content');

function showReveal(id) {
  dialog.classList.remove('wide');
  dialogContent.innerHTML = `<div class="card reveal"><img src="${portrait(id)}" alt=""><span>${esc(champ(id).name)}</span></div><p>rejoint l’équipe !</p>`;
  if (!dialog.open) dialog.showModal();
}

/** Les champions que l'équipe n'a jamais obtenus, hors ceux de ta lootbox ouverte. */
function unowned() {
  const owned = new Set(run.players.flatMap((p) => p.champions.map((c) => c.id)));
  for (const id of run.players[run.you].boxOffer ?? []) owned.add(id);
  return config.champions.list.filter((c) => !owned.has(c.id));
}

/** Choix de la région d'une lootbox achetée. */
function showRegions() {
  const left = unowned();
  const regions = Object.keys(REGION_NAMES)
    .map((id) => ({ id, count: left.filter((c) => c.region === id).length }))
    .sort((a, b) => REGION_NAMES[a.id].localeCompare(REGION_NAMES[b.id], 'fr'));
  dialog.classList.add('wide');
  dialogContent.innerHTML = `<h2>Lootbox d’une région pour ${run.regionCost} LP</h2>
    <div class="regions">${regions.map((r) => `<button data-region="${r.id}" ${r.count ? '' : 'disabled'}>
      ${esc(REGION_NAMES[r.id])}<small>${plural(r.count, 'champion')}</small></button>`).join('')}</div>`;
  if (!dialog.open) dialog.showModal();
}

/** Contenu possible d'une lootbox de région, avant de la payer. */
function showRegion(region) {
  const list = unowned().filter((c) => c.region === region).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const me = run.players[run.you];
  const blocked = me.boxOffer ? 'Choisis d’abord un champion de ta lootbox ouverte.'
    : me.wallet < run.regionCost ? `Il te manque ${run.regionCost - me.wallet} LP.` : '';
  dialogContent.innerHTML = `<h2>Lootbox ${ofRegion(region)}</h2>
    <p>${plural(list.length, 'champion')} possible${list.length > 1 ? 's' : ''} : la lootbox en propose ${Math.min(3, list.length)}, tu en gardes un.</p>
    <ul class="catalog contents">${list.map((c) => `<li><img src="${icon(c.id)}" alt="" loading="lazy"><span>${esc(c.name)}</span></li>`).join('')}</ul>
    ${blocked ? `<p class="muted">${blocked}</p>` : ''}
    <div class="choice">
      <button data-back>Retour aux régions</button>
      <button class="primary" data-open="${region}" ${blocked ? 'disabled' : ''}>Ouvrir <b class="price">${run.regionCost} LP</b></button>
    </div>`;
}

dialogContent.addEventListener('click', async (e) => {
  const button = e.target.closest('.regions button, [data-back], [data-open]');
  if (!button || !run) return;
  if (button.hasAttribute('data-back')) return showRegions();
  if (button.dataset.region) return showRegion(button.dataset.region);
  const region = button.dataset.open;
  button.disabled = true;
  const { id } = run;
  try {
    const result = await api(`/runs/${id}/regionbox`, { region });
    if (run?.id !== id) return;
    run = result.run;
    // Les champions à choisir apparaissent sur ta carte.
    dialog.close();
    renderRun();
  } catch (err) {
    dialog.close();
    toast(err.message);
  }
});

/** Boutique du champion au choix : tout ce que l'équipe n'a jamais obtenu. */
function showCatalog() {
  const list = unowned().sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  dialog.classList.add('wide');
  dialogContent.innerHTML = `<h2>Champion au choix pour ${run.directCost} LP</h2>
    <input type="search" placeholder="Rechercher un champion" aria-label="Rechercher un champion" autofocus>
    <div class="catalog">${list.map((c) => `<button data-champion="${c.id}" data-name="${esc(simplify(c.name))}">
      <img src="${icon(c.id)}" alt="" loading="lazy"><span>${esc(c.name)}</span></button>`).join('')}</div>`;
  dialog.showModal();
}

const simplify = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

dialogContent.addEventListener('input', (e) => {
  const query = simplify(e.target.value);
  for (const button of dialogContent.querySelectorAll('.catalog button')) button.hidden = !button.dataset.name.includes(query);
});

dialogContent.addEventListener('click', async (e) => {
  const button = e.target.closest('.catalog button');
  if (!button || !run) return;
  const championId = Number(button.dataset.champion);
  if (!confirm(`Acheter ${champ(championId).name} pour ${run.directCost} LP ?`)) return;
  button.disabled = true;
  const { id } = run;
  try {
    const result = await api(`/runs/${id}/buy`, { championId });
    if (run?.id !== id) return;
    run = result.run;
    renderRun();
    showReveal(championId);
  } catch (err) {
    dialog.close();
    toast(err.message);
  }
});

// ---------- Suivi ----------

/** Redemande la run tant que sa page est affichée ; c'est aussi ce qui déclenche la recherche de parties. */
function follow(id) {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (run?.id !== id) return;
    if (!document.hidden) {
      try {
        const next = await api(`/runs/${id}`);
        // Une réponse partie avant ta dernière action ne doit pas l'écraser.
        if (run?.id !== id) return;
        if (next.version >= run.version && JSON.stringify(next) !== JSON.stringify(run)) {
          run = next;
          renderRun();
        }
      } catch {
        // Coupure passagère : nouvel essai au prochain tour.
      }
    }
    if (run?.id === id) follow(id);
  }, REFRESH_MS);
}

// ---------- Navigation ----------

async function route() {
  clearTimeout(timer);
  document.querySelector('#box-dialog').close();
  run = null;
  if (!config.user) return authPage();
  const admin = location.hash === '#/admin' && config.user.admin;
  if (!config.user.riot && !admin) return linkPage();
  const id = /^#\/run\/([\w-]+)$/.exec(location.hash)?.[1];
  for (const link of document.querySelectorAll('#account a')) {
    link.toggleAttribute('aria-current', link.getAttribute('href') === (location.hash || '#/'));
  }
  try {
    if (admin) return await adminPage();
    if (location.hash === '#/runs') return await myRuns();
    if (!id) return home();
    run = await api(`/runs/${id}`);
    renderRun();
    follow(id);
  } catch (err) {
    app.innerHTML = `<p class="banner error">${esc(err.message)}</p><p><a href="#/">Retour à l’accueil</a></p>`;
  }
}

config = await api('/config');
champions = new Map(config.champions.list.map((c) => [c.id, c]));
document.querySelector('#demo-tag').hidden = !config.demo;
setUser(config.user);
const leave = (path) => async () => {
  try {
    const { user = null } = await api(path, {});
    setUser(user);
    if (location.hash && location.hash !== '#/') location.hash = '#/';
    else await route();
  } catch (err) {
    toast(err.message);
  }
};
document.querySelector('#logout').addEventListener('click', leave('/logout'));
document.querySelector('#unlink').addEventListener('click', () => {
  if (confirm('Dissocier ton compte Riot ? Tu n’auras plus accès à tes runs tant que tu ne l’auras pas réassocié.')) leave('/riot/unlink')();
});
addEventListener('hashchange', route);
route();
