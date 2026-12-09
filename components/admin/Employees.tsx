'use client';
import { useEffect, useState } from 'react';
import { api, post } from '@/lib/client';
import type { Emp } from './types';

export function Employees() {
  const [emps, setEmps] = useState<Emp[]>([]);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; pw?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget, f = Object.fromEntries(new FormData(form));
    setBusy(true); setMsg(null);
    try {
      const r = await post<{ emp_no: string; name: string; password: string | null }>('/api/admin/employees', f);
      setMsg({ ok: true, text: `${r.name} (${r.emp_no}) added.`, pw: r.password ?? undefined });
      form.reset(); load();
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); }
    setBusy(false);
  }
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
    <section className="grid">
    <form className="card" onSubmit={add}>
      <h3>Add employee</h3>
      <div className="row field">
        <div><label htmlFor="n-id">Employee ID</label><input id="n-id" name="emp_no" required maxLength={32} autoCapitalize="characters" /></div>
        <div><label htmlFor="n-name">Name</label><input id="n-name" name="name" required maxLength={100} /></div>
        <div><label htmlFor="n-dept">Department</label><input id="n-dept" name="department" maxLength={100} /></div>
        <div><label htmlFor="n-pw">Password</label><input id="n-pw" name="password" minLength={6} autoComplete="new-password" placeholder="Leave blank to generate" /></div>
        <button className="btn" disabled={busy}>{busy ? 'Adding…' : 'Add'}</button>
      </div>
      {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="status">
        {msg.text}{msg.pw && <> Their password is <b style={{ userSelect: 'all', fontFamily: 'monospace' }}>{msg.pw}</b>. Give it to them now; it can't be shown again.</>}
      </div>}
    </form>
    <div className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <div><label htmlFor="q">Search</label><input id="q" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, ID or department" /></div>
      </div>
      <div className="table"><table>
        <thead><tr><th>ID</th><th>Name</th><th>Department</th><th>Today</th><th>Status</th><th title="Field staff can check in anywhere and log checkpoints at shops and customers">Field staff</th><th /></tr></thead>
        <tbody>{list.length ? list.map(e => (
          <tr key={e.id} style={{ opacity: e.active ? 1 : 0.55 }}>
            <td>{e.emp_no}</td><td><a className="name" href={`/admin/employee/${e.id}`} title="Open report"><b>{e.name}</b></a></td><td>{e.department}</td>
            <td>{e.last ? <span className={`pill ${e.last}`}>{e.last === 'in' ? 'In' : 'Out'}</span> : <span className="muted">–</span>}</td>
            <td>{e.active ? 'Active' : 'Inactive'}</td>
            <td><label className="toggle"><input type="checkbox" checked={e.field} onChange={() => update(e, { field: !e.field })}
              aria-label={`${e.name} is field staff`} /> {e.field ? 'Yes' : 'No'}</label></td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <a className="btn ghost sm" href={`/admin/employee/${e.id}`}>Report</a>{' '}
              <button className="btn ghost sm" onClick={() => resetPw(e)}>Reset password</button>{' '}
              <button className="btn ghost sm" onClick={() => update(e, { active: !e.active })}>{e.active ? 'Deactivate' : 'Activate'}</button>
            </td>
          </tr>
        )) : <tr><td colSpan={7} className="muted">{emps.length ? 'No matches' : 'No employees yet — add one above or use Import.'}</td></tr>}</tbody>
      </table></div>
    </div>
    </section>
  );
}
