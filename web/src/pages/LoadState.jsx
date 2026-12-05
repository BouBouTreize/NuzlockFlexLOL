export default function LoadState({ error }) {
  if (!error) return <p>Chargement…</p>;
  return <><p className="banner error">{error}</p><p><a href="#/">Retour à l’accueil</a></p></>;
}
