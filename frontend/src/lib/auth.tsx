import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedHandler, tokenStore } from './api';

export interface Me {
  id: number; name: string; username: string; roles: string[]; isOwner: boolean;
  permissions: string[]; warehouseIds: number[] | null;
}
interface Ctx {
  me: Me | null; loading: boolean;
  /** সবগুলো permission থাকলে true */
  can: (...p: string[]) => boolean;
  /** যেকোনো একটা থাকলে true */
  canAny: (...p: string[]) => boolean;
  login: (u: string, p: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
}
const AuthCtx = createContext<Ctx | null>(null);
export const useAuth = () => {
  const c = useContext(AuthCtx);
  if (!c) throw new Error('AuthProvider নেই');
  return c;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(!!tokenStore.get());

  const refresh = useCallback(async () => {
    try { setMe((await api.get<Me>('/auth/me')).data); } catch { setMe(null); } finally { setLoading(false); }
  }, []);

  const logout = useCallback(() => { tokenStore.clear(); setMe(null); qc.clear(); }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(() => { setMe(null); qc.clear(); });
    if (tokenStore.get()) refresh();
  }, [refresh, qc]);

  const login = useCallback(async (username: string, password: string) => {
    const { data } = await api.post<{ token: string }>('/auth/login', { username, password });
    tokenStore.set(data.token);
    await refresh();
  }, [refresh]);

  const value = useMemo<Ctx>(() => ({
    me, loading, login, logout, refresh,
    can: (...p) => !!me && (me.isOwner || p.every((x) => me.permissions.includes(x))),
    canAny: (...p) => !!me && (me.isOwner || p.some((x) => me.permissions.includes(x))),
  }), [me, loading, login, logout, refresh]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
