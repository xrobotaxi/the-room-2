import { createContext, useContext } from 'react';
export const Session = createContext({ user: null, setUser: () => {}, theme: 'standard', setTheme: () => {} });
export const useSession = () => useContext(Session);
