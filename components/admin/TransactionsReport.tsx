'use client';
import { SearchBox } from './SearchBox';
import { useEffect, useState } from 'react';
import { Shell } from '../Shell';
import { TABS } from './AdminApp';
import { api } from '@/lib/client';
import { COMPANY, hhmm, type TxGroup, type WorkRules } from '@/lib/hr';
import type { Emp } from './types';

type Tx = { from: string; to: string; rules: WorkRules; departments: string[]; groups: TxGroup[] };

const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
const monthTitle = (m: string) => new Date(m + '-01T00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }).toUpperCase();
const clock = (ts: number | null) => ts ? new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '';
const dur = (m: number | null) => m == null ? '' : hhmm(m);

/** DAEMA's monthly "Attendance Transactions" sheet: one table per employee, newest day first, printable in landscape. */
export function TransactionsReport(init: { month?: string; emp?: string; dept?: string }) {
  const [month, setMonth] = useState(init.month && /^\d{4}-\d{2}$/.test(init.month) ? init.month : thisMonth);
  const [emp, setEmp] = useState(init.emp ?? '');
  const [dept, setDept] = useState(init.dept ?? '');
  const [emps, setEmps] = useState<Emp[]>([]);
  const [d, setD] = useState<Tx | null>(null);
  const [err, setErr] = useState('');

  const qs = new URLSearchParams({ month, ...(emp && { emp }), ...(dept && { dept }) }).toString();
  useEffect(() => { api<Emp[]>('/api/admin/employees').then(setEmps).catch(() => {}); }, []);
  useEffect(() => {
    setD(null); setErr('');
    history.replaceState(null, '', `/admin/transactions?${qs}`);
    api<Tx>(`/api/admin/transactions?${qs}`).then(setD).catch(e => setErr(e.message));
  }, [qs]);

  return (
    <Shell who="HR Admin" sub="daema.hr.hitbox.my" tabs={TABS} active="exp" onTab={k => { location.href = `/admin?tab=${k}`; }} right={<SearchBox />}>
      <section className="hero no-print"><div className="wrap">
        <p style={{ textTransform: 'none', margin: '0 0 6px' }}><a href="/admin?tab=exp">← Export</a></p>
        <h1>Attendance Transactions</h1>
      </div></section>

      <main className="wrap grid">
        <div className="card no-print">
          <div className="row field">
            <div><label htmlFor="tx-m">Month</label><input type="month" id="tx-m" value={month} onChange={e => e.target.value && setMonth(e.target.value)} /></div>
            <div><label htmlFor="tx-d">Department</label>
              <select id="tx-d" value={dept} onChange={e => { setDept(e.target.value); setEmp(''); }}>
                <option value="">All departments</option>
                {d?.departments.map(x => <option key={x}>{x}</option>)}
              </select></div>
            <div><label htmlFor="tx-e">Employee</label>
              <select id="tx-e" value={emp} onChange={e => setEmp(e.target.value)}>
                <option value="">All employees</option>
                {emps.filter(e => !dept || e.department === dept).map(e => <option key={e.id} value={e.id}>{e.name} ({e.emp_no})</option>)}
              </select></div>
          </div>
          <div className="row">
            <button className="btn" onClick={() => print()}>Print / PDF</button>
            <a className="btn ghost" href={`/api/admin/export?kind=tx&${qs}`}>Download CSV</a>
          </div>
          {d && <p className="muted small" style={{ marginTop: 10 }}>
            Work {d.rules.start}–{d.rules.end}{d.rules.breakMin ? `, ${d.rules.breakMin} min break` : ''}; {d.rules.holidays.filter(h => h.date >= d.from && h.date <= d.to).length} holiday(s) this month.
            Change these under <a href="/admin?tab=set">Settings → Working hours</a>. Approved leave shows in Remark (AL, MC…).</p>}
        </div>
        {err && <div className="msg show err">{err}</div>}
        {!d && !err && <p className="muted">Loading…</p>}
        {d && !d.groups.length && <div className="card muted">No employees match.</div>}

        {d?.groups.map(g => (
          <section key={g.employee.id} className="tx-sheet">
            <h2 className="tx-title">Attendance Transactions for {monthTitle(month)}</h2>
            <dl className="tx-head">
              <dt>Employer</dt><dd>{COMPANY.toUpperCase()}</dd>
              <dt>Department</dt><dd>{g.employee.department || '–'}</dd>
              <dt>Employee</dt><dd>{g.employee.name} ({g.employee.emp_no})</dd>
            </dl>
            <div className="table"><table className="tx">
              <thead><tr><th>Date</th><th>ID</th><th>Name</th><th>Status</th><th>First Check In</th><th>Last Check Out</th>
                <th>Duration</th><th>Break</th><th>Actual</th><th>Late (Hours)</th><th>OT (Mins)</th><th>Remark</th></tr></thead>
              <tbody>
                {g.rows.map(r => (
                  <tr key={r.date} className={r.status === 'Absent' ? 'absent' : ''}>
                    <td>{r.date}</td><td>{g.employee.emp_no}</td><td>{g.employee.name.toUpperCase()}</td><td>{r.status}</td>
                    <td>{clock(r.first_in)}</td><td>{clock(r.last_out)}</td><td>{dur(r.durationMin)}</td><td>{dur(r.breakMin)}</td>
                    <td>{dur(r.actualMin)}</td><td className={r.lateHours ? 'late' : ''}>{r.lateHours.toFixed(2)}</td><td className={r.otMin ? 'ot' : ''}>{r.otMin}</td><td>{r.remark}</td>
                  </tr>
                ))}
                {!g.rows.length && <tr><td colSpan={12} className="muted">No working days in this range yet</td></tr>}
              </tbody>
              <tfoot><tr>
                <td colSpan={3}><b>Grand Total</b> · {g.employee.name.toUpperCase()}</td>
                <td>{g.total.present} present{g.total.absent ? `, ${g.total.absent} absent` : ''}{g.total.leave ? `, ${g.total.leave} leave` : ''}</td>
                <td colSpan={4} /><td><b>{hhmm(g.total.actualMin)}</b></td><td><b>{g.total.lateHours.toFixed(2)}</b></td><td><b>{g.total.otMin}</b></td><td />
              </tr></tfoot>
            </table></div>
          </section>
        ))}
      </main>
    </Shell>
  );
}
