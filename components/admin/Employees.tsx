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

  const s = q.toLowerCase();
  const list = emps.filter(e => !s || `${e.emp_no} ${e.name} ${e.department}`.toLowerCase().includes(s));

  return (
    <section>
    <div className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <div><label htmlFor="q">Search</label><input id="q" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, ID or department" /></div>
        <a className="btn" href="/admin/employee/new" style={{ flex: '0 0 auto', alignSelf: 'flex-end' }}>+ Add employee</a>
      </div>
      <div className="table"><table>
        <thead><tr><th>ID</th><th>Name</th><th>Department</th><th>Today</th><th>Status</th><th title="Field staff can check in anywhere and log checkpoints at shops and customers">Field staff</th><th /></tr></thead>
        <tbody>{list.length ? list.map(e => (
          <tr key={e.id} className="rowlink" style={{ opacity: e.active ? 1 : 0.55 }} title={`Open ${e.name}'s attendance report`}
            onClick={ev => { // whole row opens the report; links, buttons and the toggle keep their own action
              if ((ev.target as HTMLElement).closest('a, button, input, label') || getSelection()?.toString()) return;
              if (ev.ctrlKey || ev.metaKey) window.open(`/admin/employee/${e.id}`); else location.href = `/admin/employee/${e.id}`;
            }}>
            <td>{e.emp_no}</td><td><a className="name" href={`/admin/employee/${e.id}`} title="Open report"><b>{e.name}</b></a></td><td>{e.department}</td>
            <td>{e.last ? <span className={`pill ${e.last}`}>{e.last === 'in' ? 'In' : 'Out'}</span> : <span className="muted">–</span>}</td>
            <td>{e.active ? 'Active' : 'Inactive'}</td>
            <td><label className="toggle"><input type="checkbox" checked={e.field} onChange={() => update(e, { field: !e.field })}
              aria-label={`${e.name} is field staff`} /> {e.field ? 'Yes' : 'No'}</label></td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <a className="btn ghost sm" href={`/admin/employee/${e.id}/edit`}>Edit</a>{' '}
              {!e.active && <><a className="btn ghost sm danger" href={`/admin/employee/${e.id}/edit#delete`}>Delete</a>{' '}</>}
              <button className="btn ghost sm" onClick={() => (e.active ? confirm(`Deactivate ${e.name}? They will be signed out and can't sign in until reactivated.`) : true) && update(e, { active: !e.active })}>{e.active ? 'Deactivate' : 'Activate'}</button>
            </td>
          </tr>
        )) : <tr><td colSpan={7} className="muted">{emps.length ? 'No matches' : 'No employees yet. Use + Add employee or Import.'}</td></tr>}</tbody>
      </table></div>
    </div>
    </section>
  );
}
