import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../context.js';
import { usePending } from '../hooks.js';
import { portrait } from '../utils.js';

/** Une équipe tirée au hasard, avec un champion tombé : le principe du jeu en une image. */
function FallenParty() {
  const { config } = useApp();
  const [party] = useState(() => {
    const pool = [...config.champions.list];
    return Array.from({ length: 5 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  });
  return (
    <div className="party" aria-hidden="true">
      {party.map((c, i) => <figure key={c.id} className={i === 3 ? 'dead' : ''}><img src={portrait(c)} alt="" /></figure>)}
    </div>
  );
}

function AccountForm({ name, hidden, children }) {
  const { setUser, toast } = useApp();
  const [pending, run] = usePending(toast);
  const submit = (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    run(async () => {
      const { user } = await api(`/${name}`, { username: form.get('username'), password: form.get('password') });
      setUser(user);
    });
  };
  return <form className="stack" hidden={hidden} onSubmit={submit}>{children(pending)}</form>;
}

export default function Auth() {
  const [tab, setTab] = useState('login');
  const tabButton = (id, label) => <button type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>;
  return (
    <div className="auth">
      <section className="pitch">
        <h1>Nuzlol Challenge FLEXIBLE!!!</h1>
        <p>Nuzlocke à cinq en Flex classée. Huit arènes, une Ligue, et aucune résurrection.</p>
        <FallenParty />
      </section>
      <section className="frame gate">
        <div className="tabs">{tabButton('login', 'Connexion')}{tabButton('register', 'Créer un compte')}</div>
        <AccountForm name="login" hidden={tab !== 'login'}>{(pending) => <>
          <label>Identifiant<input name="username" autoComplete="username" required /></label>
          <label>Mot de passe<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="primary" disabled={pending}>Se connecter</button>
        </>}</AccountForm>
        <AccountForm name="register" hidden={tab !== 'register'}>{(pending) => <>
          <label>Identifiant<input name="username" autoComplete="username" minLength={3} maxLength={20} pattern="[A-Za-z0-9_\-]+" required /></label>
          <label>Mot de passe (8 caractères minimum)<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={200} required /></label>
          <button className="primary" disabled={pending}>Créer mon compte</button>
        </>}</AccountForm>
      </section>
    </div>
  );
}
