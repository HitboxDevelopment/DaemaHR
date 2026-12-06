'use client';
import { useEffect, useState } from 'react';
import { api, post } from '@/lib/client';
import type { Emp } from './types';

export function Employees() {
  const [emps, setEmps] = useState<Emp[]>([]);
  const [q, setQ] = useState('');
  const load = () => api<Emp[]>('/api/admin/employees').then(setEmps);
  useEffect(() => { load(); }, []);

  async function update(e: Emp, body: object, done?: string) {
    try { await post(`/api/admin/employees/${e.id}`, body); if (done) alert(done); load(); }
    catch (err) { alert((err as Error).message); }
  }
  function resetPw(e: Emp) {
    const password = prompt(`New password for ${e.emp_no} (min 6 characters):`);
    if (password) update(e, { password }, 'Password updated. The employee will need to sign in again.');
  }

  const s = q.toLowerCase();
  const list = emps.filter(e => !s || `${e.emp_no} ${e.name} ${e.department}`.toLowerCase().includes(s));

  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <div><label htmlFor="q">Search</label><input id="q" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, ID or department" /></div>
      </div>
      <div className="table"><table>
        <thead><tr><th>ID</th><th>Name</th><th>Department</th><th>Today</th><th>Status</th><th /></tr></thead>
        <tbody>{list.length ? list.map(e => (
          <tr key={e.id} style={{ opacity: e.active ? 1 : 0.55 }}>
            <td>{e.emp_no}</td><td><b>{e.name}</b></td><td>{e.department}</td>
            <td>{e.last ? <span className={`pill ${e.last}`}>{e.last === 'in' ? 'In' : 'Out'}</span> : <span className="muted">–</span>}</td>
            <td>{e.active ? 'Active' : 'Inactive'}</td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <button className="btn ghost sm" onClick={() => resetPw(e)}>Reset password</button>{' '}
              <button className="btn ghost sm" onClick={() => update(e, { active: !e.active })}>{e.active ? 'Deactivate' : 'Activate'}</button>
            </td>
          </tr>
        )) : <tr><td colSpan={6} className="muted">{emps.length ? 'No matches' : 'No employees yet — use Import to add them.'}</td></tr>}</tbody>
      </table></div>
    </section>
  );
}
