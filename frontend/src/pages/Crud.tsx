import { useMemo, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Empty, ErrorBox, FormModal, useLoad, type Field } from '../ui';

export interface Column { key: string; label: string; num?: boolean; render?: (row: any) => any }
interface Props { title: string; endpoint: string; perm: string; columns: Column[]; fields: Field[]; defaults?: any; toForm?: (r: any) => any; searchKeys?: string[] }

// Product / Supplier / Customer — তিনটির জন্য একই table + form
export default function Crud({ title, endpoint, perm, columns, fields, defaults = {}, toForm, searchKeys = ['name', 'code'] }: Props) {
  const { can } = useAuth();
  const { data, error, reload } = useLoad(async () => (await api.get(endpoint)).data);
  const [edit, setEdit] = useState<any | null>(null);
  const [q, setQ] = useState('');
  const rows = useMemo(() => (data || []).filter((r: any) => !q || searchKeys.some((k) => String(r[k] ?? '').toLowerCase().includes(q.toLowerCase()))), [data, q, searchKeys]);

  const save = async (v: any) => { if (v.id) await api.put(`${endpoint}/${v.id}`, v); else await api.post(endpoint, v); reload(); };
  const del = async (r: any) => {
    if (!confirm(`"${r.name}" মুছে ফেলবেন?`)) return;
    try { await api.delete(`${endpoint}/${r.id}`); reload(); } catch (e: any) { alert(e?.response?.data?.message || 'মোছা যায়নি'); }
  };

  return (
    <>
      <div className="toolbar">
        <h2>{title} <small>({rows.length})</small></h2>
        <input className="search" placeholder="খুঁজুন…" value={q} onChange={(e) => setQ(e.target.value)} />
        {can(`${perm}.create`) && <button className="btn" onClick={() => setEdit({ ...defaults })}>+ নতুন</button>}
      </div>
      <ErrorBox msg={error} />
      {!data ? <p className="muted">লোড হচ্ছে…</p> : rows.length === 0 ? <Empty /> : (
        <div className="table-wrap"><table>
          <thead><tr>{columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}<th /></tr></thead>
          <tbody>{rows.map((r: any) => (
            <tr key={r.id}>
              {columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
              <td className="row-actions">
                {can(`${perm}.edit`) && <button className="link" onClick={() => setEdit(toForm ? toForm(r) : r)}>এডিট</button>}
                {can(`${perm}.delete`) && <button className="link danger" onClick={() => del(r)}>মুছুন</button>}
              </td>
            </tr>))}</tbody>
        </table></div>
      )}
      {edit && <FormModal title={edit.id ? `${title} এডিট` : `নতুন — ${title}`} fields={fields} initial={edit} onSave={save} onClose={() => setEdit(null)} />}
    </>
  );
}
