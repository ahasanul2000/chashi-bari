import { api, money } from '../api';
import { Badge, Empty, ErrorBox, useLoad } from '../ui';

export default function Dashboard() {
  const { data: d, error } = useLoad(async () => (await api.get('/dashboard')).data);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <p className="muted">লোড হচ্ছে…</p>;
  const cards: [string, any, string?][] = [
    ['মোট Product', d.products],
    ['কম Stock', d.lowStock, d.lowStock ? 'warn' : ''],
    ['Stock শেষ / মাইনাস', d.outOfStock, d.outOfStock ? 'bad' : ''],
    ['Customer', d.customers],
  ];
  if (d.stockValue !== undefined) { cards.push(['Stock-এর মূল্য (ক্রয় দামে)', money(d.stockValue)]); cards.push(['Supplier-কে বাকি', money(d.supplierDue), d.supplierDue > 0 ? 'warn' : '']); }
  return (
    <>
      <h2>Dashboard</h2>
      <div className="cards">{cards.map(([l, v, k]) => <div key={l} className={`card ${k || ''}`}><div className="label">{l}</div><div className="value">{v}</div></div>)}</div>
      <h3>🔔 মনোযোগ দরকার</h3>
      {d.attention.length === 0 ? <Empty>সব Stock ঠিক আছে ✅</Empty> : (
        <table><thead><tr><th>ID</th><th>পণ্য</th><th className="num">আছে</th><th className="num">Minimum</th><th>অবস্থা</th></tr></thead>
          <tbody>{d.attention.map((a: any) => (
            <tr key={a.code}><td>{a.code}</td><td>{a.name}</td><td className="num">{a.left}</td><td className="num">{a.min}</td>
              <td><Badge kind={a.status === 'low' ? 'warn' : 'bad'}>{a.status === 'low' ? 'কম' : a.status === 'out' ? 'শেষ' : 'মাইনাস'}</Badge></td></tr>
          ))}</tbody></table>
      )}
    </>
  );
}
