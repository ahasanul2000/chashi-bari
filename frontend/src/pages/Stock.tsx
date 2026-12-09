import { useState } from 'react';
import { api, money, today } from '../api';
import { useAuth } from '../auth';
import { Badge, Empty, ErrorBox, FormModal, Modal, useLoad, type Field } from '../ui';

const TYPE_LABEL: Record<string, string> = { purchase: 'কেনা', wastage: 'নষ্ট', adjust_plus: 'Adjust (+)', adjust_minus: 'Adjust (−)', supplier_payment: 'Supplier পেমেন্ট' };
const STATUS: Record<string, [string, string]> = { ok: ['ok', 'ঠিক'], low: ['warn', 'কম'], out: ['bad', 'শেষ'], negative: ['bad', 'মাইনাস ⚠'] };

export default function Stock() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'levels' | 'moves'>('levels');
  const [adding, setAdding] = useState<string | null>(null); // null | 'pick' | stock type
  const [filter, setFilter] = useState('');
  const [type, setType] = useState('');
  const cost = can('products.cost');
  const levels = useLoad(async () => (await api.get('/stock/levels')).data);
  const moves = useLoad(async () => (await api.get('/stock/movements', { params: { type: type || undefined } })).data, [type]);
  const products = useLoad(async () => (await api.get('/products')).data);
  const suppliers = useLoad(async () => (can('suppliers.view') ? (await api.get('/suppliers')).data : []));
  const reload = () => { levels.reload(); moves.reload(); suppliers.reload(); };

  const fields = (t: string): Field[] => t === 'supplier_payment'
    ? [{ key: 'supplierId', label: 'Supplier', type: 'select', required: true, options: (suppliers.data || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.name}` })) }, { key: 'paid', label: 'পরিশোধ (৳)', type: 'number', required: true, half: true }, { key: 'date', label: 'তারিখ', type: 'date', required: true, half: true }, { key: 'note', label: 'নোট', type: 'textarea' }]
    : [{ key: 'productId', label: 'Product', type: 'select', required: true, options: (products.data || []).map((p: any) => ({ value: p.id, label: `${p.code} — ${p.name}` })) },
      { key: 'quantity', label: 'Quantity', type: 'number', required: true, half: true }, { key: 'date', label: 'তারিখ', type: 'date', required: true, half: true },
      ...(t === 'purchase' ? [
        ...(cost ? [{ key: 'unitCost', label: 'Unit Cost (ফাঁকা = product-এর দাম)', type: 'number' as const, half: true }, { key: 'paid', label: 'এখনই পরিশোধ (৳)', type: 'number' as const, half: true }] : []),
        { key: 'supplierId', label: 'Supplier', type: 'select' as const, options: (suppliers.data || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.name}` })) }] : []),
      { key: 'note', label: 'কারণ / নোট', type: 'textarea' }];

  const del = async (id: number) => { if (confirm('এই entry মুছবেন? Stock ও হিসাব বদলে যাবে।')) { await api.delete(`/stock/movements/${id}`); reload(); } };

  const lv = (levels.data || []).filter((r: any) => !filter || `${r.code} ${r.name} ${r.category}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <div className="toolbar">
        <h2>Stock</h2>
        <div className="tabs"><button className={tab === 'levels' ? 'on' : ''} onClick={() => setTab('levels')}>এখন কত আছে</button><button className={tab === 'moves' ? 'on' : ''} onClick={() => setTab('moves')}>In / Out ইতিহাস</button></div>
        {can('stock.create') && <button className="btn" onClick={() => setAdding('pick')}>+ Entry</button>}
      </div>
      <ErrorBox msg={levels.error || moves.error} />
      {tab === 'levels' ? (
        <>
          <input className="search" placeholder="Product খুঁজুন…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {!levels.data ? <p className="muted">লোড হচ্ছে…</p> : lv.length === 0 ? <Empty /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>ID</th><th>পণ্য</th><th className="num">শুরুর</th><th className="num">কেনা</th><th className="num">বিক্রি</th><th className="num">নষ্ট</th><th className="num">Adjust</th><th className="num">এখন আছে</th><th className="num">Min</th>{cost && <th className="num">Stock মূল্য</th>}<th>অবস্থা</th></tr></thead>
              <tbody>{lv.map((r: any) => (
                <tr key={r.id}><td>{r.code}</td><td>{r.name}</td><td className="num">{r.opening}</td><td className="num">{r.purchased}</td><td className="num">{r.sold}</td><td className="num">{r.wastage}</td><td className="num">{r.adjust}</td>
                  <td className="num"><b>{r.left}</b> {r.unit}</td><td className="num">{r.min}</td>{cost && <td className="num">{money(r.stockValue)}</td>}
                  <td><Badge kind={STATUS[r.status][0]}>{STATUS[r.status][1]}</Badge></td></tr>))}</tbody>
            </table></div>
          )}
        </>
      ) : (
        <>
          <select value={type} onChange={(e) => setType(e.target.value)}><option value="">সব ধরন</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {!moves.data ? <p className="muted">লোড হচ্ছে…</p> : moves.data.length === 0 ? <Empty>কোনো entry নেই</Empty> : (
            <div className="table-wrap"><table>
              <thead><tr><th>তারিখ</th><th>ধরন</th><th>পণ্য</th><th className="num">Qty</th>{cost && <><th className="num">Unit Cost</th><th className="num">মোট</th><th className="num">পরিশোধ</th></>}<th>Supplier</th><th>নোট</th><th>কে লিখেছে</th><th /></tr></thead>
              <tbody>{moves.data.map((m: any) => (
                <tr key={m.id}><td>{m.date}</td><td><Badge kind={m.type === 'purchase' ? 'ok' : m.type === 'wastage' ? 'bad' : 'warn'}>{TYPE_LABEL[m.type]}</Badge></td><td>{m.product ? `${m.product.code} ${m.product.name}` : '—'}</td><td className="num">{m.quantity || '—'}</td>
                  {cost && <><td className="num">{m.unitCost ? money(m.unitCost) : '—'}</td><td className="num">{m.total ? money(m.total) : '—'}</td><td className="num">{m.paid ? money(m.paid) : '—'}</td></>}
                  <td>{m.supplier?.name ?? '—'}</td><td>{m.note ?? ''}</td><td>{m.createdBy ?? ''}</td>
                  <td>{can('stock.delete') && <button className="link danger" onClick={() => del(m.id)}>মুছুন</button>}</td></tr>))}</tbody>
            </table></div>
          )}
        </>
      )}
      {adding === 'pick' && (
        <Modal title="কী entry করবেন?" onClose={() => setAdding(null)}>
          <div className="pick-grid">
            {Object.entries(TYPE_LABEL).filter(([k]) => cost || k !== 'supplier_payment').map(([k, v]) => <button key={k} className="btn ghost" onClick={() => setAdding(k)}>{v}</button>)}
          </div>
        </Modal>
      )}
      {adding && adding !== 'pick' && (
        <FormModal title={`Stock Entry — ${TYPE_LABEL[adding]}`} fields={fields(adding)} initial={{ date: today() }}
          onSave={async (v) => { await api.post('/stock/movements', { ...v, type: adding }); reload(); }} onClose={() => setAdding(null)} />
      )}
    </>
  );
}
