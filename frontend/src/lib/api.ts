import axios, { AxiosError } from 'axios';
import { getLang, t } from '@/i18n';
import { C } from '@/i18n/common';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

const TOKEN = 'cb.token';
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN),
  set: (t: string) => localStorage.setItem(TOKEN, t),
  clear: () => localStorage.removeItem(TOKEN),
};

api.interceptors.request.use((c) => {
  const tok = tokenStore.get();
  if (tok) c.headers.Authorization = `Bearer ${tok}`;
  c.headers['X-Lang'] = getLang();
  return c;
});

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

api.interceptors.response.use(
  (r) => r,
  (e: AxiosError) => {
    if (e.response?.status === 401 && !e.config?.url?.includes('/auth/login')) {
      tokenStore.clear();
      onUnauthorized();
    }
    return Promise.reject(e);
  },
);

export interface ApiIssue { field: string; message: string }
export interface ApiErrorInfo { message: string; field?: string; issues?: ApiIssue[]; status?: number }

export function apiError(e: unknown): ApiErrorInfo {
  const ax = e as AxiosError<any>;
  const d = ax?.response?.data;
  if (!ax?.response) return { message: t(ax?.message === 'Network Error' ? C.networkError : C.genericError) };
  const m = Array.isArray(d?.message) ? d.message.join(', ') : d?.message;
  const status = ax.response.status;
  return {
    message: m || t(status === 403 ? C.forbidden : status >= 500 ? C.serverError : C.genericError),
    field: d?.field,
    issues: d?.issues,
    status,
  };
}
export const errMsg = (e: unknown) => apiError(e).message;

/** তালিকার উত্তর */
export interface Page<T> { rows: T[]; total: number; page: number; pageSize: number }

export const get = <T,>(url: string, params?: Record<string, unknown>) => api.get<T>(url, { params: clean(params) }).then((r) => r.data);
export const post = <T = any,>(url: string, body?: unknown) => api.post<T>(url, body).then((r) => r.data);
export const put = <T = any,>(url: string, body?: unknown) => api.put<T>(url, body).then((r) => r.data);
export const del = <T = any,>(url: string) => api.delete<T>(url).then((r) => r.data);

function clean(p?: Record<string, unknown>) {
  if (!p) return p;
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '' && v !== 'all') o[k] = v;
  return o;
}
