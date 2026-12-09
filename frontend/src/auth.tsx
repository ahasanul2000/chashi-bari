import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export interface Me { id: number; name: string; username: string; role: string; permissions: string[] }
interface Ctx { me: Me | null; loading: boolean; can: (...p: string[]) => boolean; login: (u: string, p: string) => Promise<void>; logout: () => void }
const AuthCtx = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(!!localStorage.getItem('token'));

  const load = async () => {
    try { setMe((await api.get('/auth/me')).data); } catch { setMe(null); } finally { setLoading(false); }
  };
  useEffect(() => { if (localStorage.getItem('token')) load(); }, []);

  const login = async (username: string, password: string) => {
    const { data } = await api.post('/auth/login', { username, password });
    localStorage.setItem('token', data.token);
    await load();
  };
  const logout = () => { localStorage.removeItem('token'); setMe(null); };
  const can = (...p: string[]) => !!me && p.every((x) => me.permissions.includes(x));
  return <AuthCtx.Provider value={{ me, loading, can, login, logout }}>{children}</AuthCtx.Provider>;
}
