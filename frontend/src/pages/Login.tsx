import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { errMsg } from '../api';
import { useAuth } from '../auth';

export default function Login() {
  const { me, login } = useAuth();
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (me) return <Navigate to="/" replace />;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await login(u, p); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="logo">🌾</div>
        <h1>Chashi Bari</h1>
        <p className="muted">Admin Panel — Login করুন</p>
        <input placeholder="Username" value={u} onChange={(e) => setU(e.target.value)} autoFocus required />
        <input placeholder="Password" type="password" value={p} onChange={(e) => setP(e.target.value)} required />
        {err && <div className="err">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? '…' : 'Login'}</button>
      </form>
    </div>
  );
}
