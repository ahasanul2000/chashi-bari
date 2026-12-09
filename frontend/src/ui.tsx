import { useEffect, useState, type ReactNode } from 'react';
import { errMsg } from './api';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head"><h3>{title}</h3><button className="x" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function useLoad<T>(fn: () => Promise<T>, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => { let alive = true; fn().then((d) => alive && setData(d)).catch((e) => alive && setError(errMsg(e))); return () => { alive = false; }; }, [...deps, tick]); // eslint-disable-line
  return { data, error, reload: () => setTick((t) => t + 1) };
}

export interface Field { key: string; label: string; type?: 'text' | 'number' | 'textarea' | 'select' | 'date'; options?: { value: any; label: string }[]; required?: boolean; half?: boolean }

export function FormModal({ title, fields, initial, onSave, onClose }: { title: string; fields: Field[]; initial: any; onSave: (v: any) => Promise<void>; onClose: () => void }) {
  const [v, setV] = useState<any>(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await onSave(v); onClose(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="form-grid">
        {fields.map((f) => (
          <label key={f.key} className={f.half ? 'half' : 'full'}>
            <span>{f.label}{f.required && ' *'}</span>
            {f.type === 'textarea' ? (
              <textarea rows={2} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            ) : f.type === 'select' ? (
              <select value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} required={f.required}>
                <option value="">— বাছুন —</option>
                {f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <input type={f.type || 'text'} step={f.type === 'number' ? 'any' : undefined} value={v[f.key] ?? ''} required={f.required} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            )}
          </label>
        ))}
        {err && <div className="err full">{err}</div>}
        <div className="full actions"><button type="button" className="btn ghost" onClick={onClose}>বাতিল</button><button className="btn" disabled={busy}>{busy ? 'সেভ হচ্ছে…' : 'সেভ'}</button></div>
      </form>
    </Modal>
  );
}

export const Badge = ({ kind, children }: { kind: string; children: ReactNode }) => <span className={`badge ${kind}`}>{children}</span>;
export const Empty = ({ children = 'কিছু নেই' }: { children?: ReactNode }) => <div className="empty">{children}</div>;
export const ErrorBox = ({ msg }: { msg: string }) => (msg ? <div className="err">{msg}</div> : null);
