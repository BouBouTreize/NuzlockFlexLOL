import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

/** Charge une ressource à l'affichage de la page ; reload la redemande sans vider l'écran. */
export function useResource(path) {
  const [state, setState] = useState({ data: null, error: null });
  const reload = useCallback(async () => {
    try {
      setState({ data: await api(path), error: null });
    } catch (err) {
      setState({ data: null, error: err.message });
    }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

/** Bloque un formulaire ou un bouton le temps de la réponse. */
export function usePending(onError) {
  const [pending, setPending] = useState(false);
  const run = async (task) => {
    setPending(true);
    try {
      await task();
    } catch (err) {
      onError(err.message);
    } finally {
      setPending(false);
    }
  };
  return [pending, run];
}
