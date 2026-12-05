import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, setUnauthorizedHandler } from './api.js';
import { AppContext } from './context.js';
import Admin from './pages/Admin.jsx';
import Auth from './pages/Auth.jsx';
import Home from './pages/Home.jsx';
import Link from './pages/Link.jsx';
import MyRuns from './pages/MyRuns.jsx';
import Run from './run/Run.jsx';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return hash;
}

function useToast() {
  const [message, setMessage] = useState(null);
  const timer = useRef();
  const toast = useCallback((text) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 5000);
  }, []);
  return [message, toast];
}

function ThemeButton() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try { localStorage.setItem('theme', next); } catch { /* stockage bloqué : le choix vaut pour cette visite */ }
  };
  return <button type="button" id="theme" onClick={toggle}>{theme === 'dark' ? '☀ Mode jour' : '☾ Mode nuit'}</button>;
}

function Header({ demo, user, hash, onLogout, onUnlink }) {
  const link = (href, label) => <a href={href} aria-current={(hash || '#/') === href ? 'page' : undefined}>{label}</a>;
  return (
    <header>
      <a href="#/" className="logo"><svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#d83a45" d="M3 1h10v2h2v12H1V3h2z" /><path fill="#fff" d="M7 4h2v2h2v2H9v5H7V8H5V6h2z" /></svg>Nuzlocke Flex</a>
      {demo && <span id="demo-tag">Mode démo</span>}
      {user && (
        <div id="account" className="actions">
          {user.riot && <>{link('#/', 'Nouvelle run')}{link('#/runs', 'Mes runs')}</>}
          {user.admin && link('#/admin', 'Admin')}
          <span id="who"><b>{user.username}</b>{user.riot && <small>{user.riot.riotId}</small>}</span>
          {user.riot && <button onClick={onUnlink}>Dissocier Riot</button>}
          <button onClick={onLogout}>Déconnexion</button>
        </div>
      )}
      <ThemeButton />
    </header>
  );
}

function Page({ user, hash }) {
  if (!user) return <Auth />;
  const admin = hash === '#/admin' && user.admin;
  if (!user.riot && !admin) return <Link />;
  if (admin) return <Admin />;
  if (hash === '#/runs') return <MyRuns />;
  const id = /^#\/run\/([\w-]+)$/.exec(hash)?.[1];
  // La clé repart d'un état vierge quand on passe d'une run à une autre.
  return id ? <Run key={id} id={id} /> : <Home />;
}

export default function App() {
  const [config, setConfig] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [message, toast] = useToast();
  const hash = useHash();
  const setUser = useCallback((user) => setConfig((c) => ({ ...c, user })), []);

  useEffect(() => {
    // Session expirée : retour à l'écran de connexion.
    setUnauthorizedHandler(() => setConfig((c) => c && { ...c, user: null }));
    api('/config').then(setConfig, (err) => setLoadError(err.message));
  }, []);

  const champions = useMemo(() => new Map(config?.champions.list.map((c) => [c.id, c])), [config?.champions]);

  if (!config) return <main>{loadError ? <p className="banner error">Le site ne répond pas : {loadError}</p> : <p>Chargement…</p>}</main>;

  const champ = (id) => champions.get(id) ?? { name: '?', slug: null };
  const icon = (id) => {
    const { slug } = champ(id);
    return slug ? `https://ddragon.leagueoflegends.com/cdn/${config.champions.version}/img/champion/${slug}.png` : undefined;
  };

  const leave = async (path) => {
    try {
      const { user = null } = await api(path, {});
      setUser(user);
      if (location.hash && location.hash !== '#/') location.hash = '#/';
    } catch (err) {
      toast(err.message);
    }
  };
  const unlink = () => {
    if (confirm('Dissocier ton compte Riot ? Tu n’auras plus accès à tes runs tant que tu ne l’auras pas réassocié.')) leave('/riot/unlink');
  };

  return (
    <AppContext.Provider value={{ config, user: config.user, setUser, toast, champ, icon }}>
      <Header demo={config.demo} user={config.user} hash={hash} onLogout={() => leave('/logout')} onUnlink={unlink} />
      <main><Page user={config.user} hash={hash} /></main>
      {message && <div id="toast" role="alert">{message}</div>}
    </AppContext.Provider>
  );
}
