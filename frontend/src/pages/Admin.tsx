import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Empty, ErrorBox, FormModal, Modal, useLoad, type Field } from '../ui';

export function Users() {
  const { me } = useAuth();
  const users = useLoad(async () => (await api.get('/users')).data);
  const roles = useLoad(async () => (await api.get('/roles')).data);
  const [edit, setEdit] = useState<any | null>(null);
  const roleOpts = (roles.data || []).map((r: any) => ({ value: r.id, label: r.name }));
  const fields: Field[] = [
    { key: 'name', label: 'নাম', required: true }, { key: 'username', label: 'Username (login-এর জন্য)', required: true },
    { key: 'roleId', label: 'Role', type: 'select', required: true, options: roleOpts },
    { key: 'password', label: edit?.id ? 'নতুন Password (বদলাতে চাইলে)' : 'Password (কমপক্ষে ৬ অক্ষর)', required: !edit?.id },
  ];
  const save = async (v: any) => { if (v.id) await api.put(`/users/${v.id}`, { name: v.name, roleId: v.roleId, password: v.password || undefined, active: v.active }); else await api.post('/users', v); users.reload(); };
  const toggle = async (u: any) => { await api.put(`/users/${u.id}`, { active: !u.active }); users.reload(); };
  return (
    <>
      <div className="toolbar"><h2>User</h2><button className="btn" onClick={() => setEdit({})}>+ নতুন User</button></div>
      <ErrorBox msg={users.error} />
      {!users.data ? <p className="muted">লোড হচ্ছে…</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>নাম</th><th>Username</th><th>Role</th><th>অবস্থা</th><th /></tr></thead>
          <tbody>{users.data.map((u: any) => (
            <tr key={u.id}><td>{u.name}</td><td>{u.username}</td><td>{u.role.name}</td><td><Badge kind={u.active ? 'ok' : 'bad'}>{u.active ? 'চালু' : 'বন্ধ'}</Badge></td>
              <td className="row-actions"><button className="link" onClick={() => setEdit({ ...u, roleId: u.role.id, password: '' })}>এডিট</button>{u.id !== me?.id && <button className="link danger" onClick={() => toggle(u)}>{u.active ? 'বন্ধ করুন' : 'চালু করুন'}</button>}</td></tr>))}</tbody>
        </table></div>
      )}
      {edit && <FormModal title={edit.id ? 'User এডিট' : 'নতুন User'} fields={edit.id ? fields.filter((f) => f.key !== 'username') : fields} initial={edit} onSave={save} onClose={() => setEdit(null)} />}
    </>
  );
}

export function Roles() {
  const roles = useLoad(async () => (await api.get('/roles')).data);
  const perms = useLoad(async () => (await api.get('/auth/permissions')).data);
  const [edit, setEdit] = useState<any | null>(null);
  const [err, setErr] = useState('');
  const toggle = (k: string) => setEdit({ ...edit, permissions: edit.permissions.includes(k) ? edit.permissions.filter((x: string) => x !== k) : [...edit.permissions, k] });
  const save = async () => {
    setErr('');
    try { if (edit.id) await api.put(`/roles/${edit.id}`, edit); else await api.post('/roles', edit); setEdit(null); roles.reload(); } catch (e: any) { setErr(e?.response?.data?.message || 'সেভ হয়নি'); }
  };
  const del = async (r: any) => { if (confirm(`"${r.name}" role মুছবেন?`)) { try { await api.delete(`/roles/${r.id}`); roles.reload(); } catch (e: any) { alert(e?.response?.data?.message); } } };
  return (
    <>
      <div className="toolbar"><h2>Role ও Permission</h2><button className="btn" onClick={() => setEdit({ name: '', permissions: [] })}>+ নতুন Role</button></div>
      <p className="muted">প্রতিটি Role-এ বেছে দিন সে কী কী দেখতে বা করতে পারবে। Owner সবসময় সব পায়।</p>
      <ErrorBox msg={roles.error} />
      {!roles.data ? <p className="muted">লোড হচ্ছে…</p> : roles.data.length === 0 ? <Empty /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Role</th><th>Permission সংখ্যা</th><th /></tr></thead>
          <tbody>{roles.data.map((r: any) => (
            <tr key={r.id}><td>{r.name}</td><td>{r.name === 'Owner' ? 'সব' : r.permissions.filter(Boolean).length}</td>
              <td className="row-actions">{r.name !== 'Owner' && <><button className="link" onClick={() => setEdit({ ...r, permissions: r.permissions.filter(Boolean) })}>এডিট</button><button className="link danger" onClick={() => del(r)}>মুছুন</button></>}</td></tr>))}</tbody>
        </table></div>
      )}
      {edit && perms.data && (
        <Modal title={edit.id ? `Role এডিট — ${edit.name}` : 'নতুন Role'} onClose={() => setEdit(null)}>
          <label className="full"><span>Role-এর নাম</span><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          {Object.entries(perms.data.groups as Record<string, { key: string; label: string }[]>).map(([g, items]) => (
            <fieldset key={g}><legend>{g}</legend>{items.map((p) => <label key={p.key} className="check"><input type="checkbox" checked={edit.permissions.includes(p.key)} onChange={() => toggle(p.key)} /> {p.label}</label>)}</fieldset>
          ))}
          {err && <div className="err">{err}</div>}
          <div className="actions"><button className="btn ghost" onClick={() => setEdit(null)}>বাতিল</button><button className="btn" onClick={save}>সেভ</button></div>
        </Modal>
      )}
    </>
  );
}

export function Audit() {
  const log = useLoad(async () => (await api.get('/audit', { params: { limit: 300 } })).data);
  return (
    <>
      <div className="toolbar"><h2>Audit Log</h2><button className="btn ghost" onClick={log.reload}>Refresh</button></div>
      <ErrorBox msg={log.error} />
      {!log.data ? <p className="muted">লোড হচ্ছে…</p> : log.data.length === 0 ? <Empty /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>সময়</th><th>কে</th><th>কী</th><th>কোথায়</th><th>তথ্য</th><th>ফল</th></tr></thead>
          <tbody>{log.data.map((l: any) => (
            <tr key={l.id}><td className="nowrap">{new Date(l.createdAt).toLocaleString('en-GB')}</td><td>{l.userName ?? '—'}</td><td>{l.method}</td><td>{l.path.replace('/api', '')}</td>
              <td className="small">{l.body ? JSON.stringify(l.body).slice(0, 140) : ''}</td><td><Badge kind={l.statusCode < 400 ? 'ok' : 'bad'}>{l.statusCode}</Badge></td></tr>))}</tbody>
        </table></div>
      )}
    </>
  );
}
