import { createContext, useContext } from 'react';
export const Session = createContext({ user: null, setUser: () => {} });
export const useSession = () => useContext(Session);
