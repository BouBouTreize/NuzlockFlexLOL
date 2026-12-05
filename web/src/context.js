import { createContext, useContext } from 'react';

/** Configuration du site, utilisateur connecté, champions et messages d'erreur. */
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
