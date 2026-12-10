import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../context.js';

const REFRESH_MS = 10_000;

/** La run affichée, tenue à jour, et les actions du joueur dessus. */
export function useRun(id) {
  const { toast } = useApp();
  const [run, setRun] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let stopped = false;
    let timer;
    // Redemande la run tant que sa page est affichée ; c'est aussi ce qui déclenche la recherche de parties.
    const follow = () => {
      timer = setTimeout(async () => {
        if (!document.hidden) {
          try {
            const next = await api(`/runs/${id}`);
            // Une réponse partie avant ta dernière action ne doit pas l'écraser.
            // Sans changement, on garde le même objet : rien n'est redessiné.
            if (!stopped) setRun((prev) => (next.version >= prev.version && JSON.stringify(next) !== JSON.stringify(prev) ? next : prev));
          } catch {
            // Coupure passagère : nouvel essai au prochain tour.
          }
        }
        if (!stopped) follow();
      }, REFRESH_MS);
    };
    api(`/runs/${id}`).then(
      (first) => { if (!stopped) { setRun(first); follow(); } },
      (err) => { if (!stopped) setError(err.message); },
    );
    return () => {
      stopped = true;
      mounted.current = false;
      clearTimeout(timer);
    };
  }, [id]);

  /** Envoie une action ; renvoie la réponse si elle a réussi et que la page est toujours là, sinon false. */
  const act = async (action, data = {}, key = action) => {
    setBusy(key);
    try {
      const result = await api(`/runs/${id}/${action}`, action === 'refresh' ? {} : data);
      if (!mounted.current) return false;
      setRun(result.run);
      return result;
    } catch (err) {
      toast(err.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  return { run, error, busy, act };
}
