'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, post } from '@/lib/client';
import { leaveId, type WorkRules } from '@/lib/hr';
import { LogLeave } from './LogLeave';

type Row = {
  id: number; user_id: number; emp_no: string; name: string; department: string; type: string; start_day: string; end_day: string;
  half: 'am' | 'pm' | null; days: number; reason: string; attachment: boolean; attachment_url: string | null; status: string;
  created: number; decided_at: number | null; decided_by: string | null; note: string | null;
  balance: { name: string; days: number; used: number; pending: number; left: number | null } | null;
};
const PILL: Record<string, string> = { pending: 'warn', approved: 'in', rejected: 'bad', cancelled: '' };
const fmtDay = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtN = (n: number) => String(+n.toFixed(1));
const when = (l: Row) => `${fmtDay(l.start_day)}${l.end_day !== l.start_day ? ` – ${fmtDay(l.end_day)}` : ''}${l.half ? ` (${l.half === 'am' ? 'morning' : 'afternoon'})` : ''}`;

/** HR: approve or reject pending applications, and look back over past ones. */
export function LeavePanel({ onCount }: { onCount?: (n: number) => void }) {
  const [pending, setPending] = useState<Row[] | null>(null);
  const [status, setStatus] = useState('approved');
  useEffect(() => { const s = new URLSearchParams(location.search).get('status'); if (s) setStatus(s); }, []);
  const [past, setPast] = useState<Row[] | null>(null);
  const [zoom, setZoom] = useState('');
  const [err, setErr] = useState('');
  const [log, setLog] = useState<number | 0 | null>(null); // open "Log leave", optionally for one employee
  const [rules, setRules] = useState<WorkRules | null>(null);
  useEffect(() => {
    const l = new URLSearchParams(location.search).get('log');
    if (l != null) setLog(Number(l) || 0);
  }, []);
  useEffect(() => { if (log != null && !rules) api<{ workRules: WorkRules }>('/api/admin/settings').then(x => setRules(x.workRules)); }, [log, rules]);

  const load = useCallback(() => Promise.all([api<Row[]>('/api/admin/leave'), api<Row[]>('/api/admin/leave?status=' + status)])
    .then(([p, h]) => { setPending(p); setPast(h); onCount?.(p.length); setErr(''); })
    .catch(e => setErr(e.message)), [status, onCount]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { // jump to a leave opened from search
    const el = past && location.hash ? document.getElementById(location.hash.slice(1)) : null;
    el?.scrollIntoView({ block: 'center' }); el?.classList.add('hit');
  }, [past]);

  async function decide(l: Row, decision: 'approved' | 'rejected') {
    const note = decision === 'rejected' ? prompt(`Reason for rejecting ${l.name}'s ${l.type} (shown to them):`) : '';
    if (note === null) return;
    try { await post('/api/admin/leave', { id: l.id, decision, note }); await load(); } catch (e) { setErr((e as Error).message); load(); }
  }

  return (
    <section className="grid">
      {err && <div className="msg show err">{err}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => setLog(0)}>+ Log leave</button></div>
      {log != null && <LogLeave rules={rules} preset={log || undefined} onClose={() => setLog(null)}
        onDone={() => { setLog(null); setStatus('approved'); load(); history.replaceState(null, '', '/admin?tab=leave'); }} />}
      <div className="card"><h3>Waiting for approval {!!pending?.length && <span className="pill warn">{pending.length}</span>}</h3>
        {!pending ? <p className="muted">Loading…</p> : !pending.length ? <p className="muted">Nothing waiting. 🎉</p> : (
          <div className="grid">{pending.map(l => (
            <article key={l.id} id={`lv${l.id}`} className="leave-card">
              <div className="leave-main">
                <a href={`/admin/employee/${l.user_id}?from=${l.start_day}&to=${l.end_day}`} className="name"><b>{l.name}</b></a>
                <span className="muted small"> · {l.emp_no}{l.department && ` · ${l.department}`}</span>
                <p style={{ margin: '6px 0' }}><span className="pill">{l.type}</span> <b>{fmtN(l.days)} day{l.days === 1 ? '' : 's'}</b> · {when(l)}</p>
                {l.reason && <p className="small" style={{ margin: '0 0 6px' }}>“{l.reason}”</p>}
                {l.balance && <p className="muted small" style={{ margin: 0 }}>
                  {l.balance.name}: {l.balance.days ? `${fmtN(l.balance.used)} of ${l.balance.days} used in ${l.start_day.slice(0, 4)}, ${fmtN(l.balance.left!)} left after this and other waiting applications` : 'no yearly limit'}</p>}
                <p className="muted small mono" style={{ margin: '4px 0 0' }}>{leaveId(l.id)} · applied {new Date(l.created).toLocaleString('en-MY')}</p>
              </div>
              {l.attachment_url ? <img className="leave-doc" src={l.attachment_url} alt={`Document for ${leaveId(l.id)}`} onClick={() => setZoom(l.attachment_url!)} />
                : l.attachment ? <span className="muted small">Document unavailable</span> : <span className="muted small">No document</span>}
              <div className="row leave-act">
                <button className="btn sm" onClick={() => decide(l, 'approved')}>Approve</button>
                <button className="btn ghost sm" onClick={() => decide(l, 'rejected')}>Reject</button>
              </div>
            </article>
          ))}</div>
        )}
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>History</h3>
          <select aria-label="Show" value={status} onChange={e => setStatus(e.target.value)} style={{ flex: '0 1 180px' }}>
            <option value="approved">Approved</option><option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option><option value="all">All</option>
          </select>
        </div>
        <div className="table"><table>
          <thead><tr><th>Ref</th><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Status</th><th>Decided</th></tr></thead>
          <tbody>{past?.length ? past.map(l => (
            <tr key={l.id} id={`lv${l.id}`}>
              <td className="mono small">{leaveId(l.id)}</td>
              <td><a className="name" href={`/admin/employee/${l.user_id}?from=${l.start_day}&to=${l.end_day}`}><b>{l.name}</b></a><br /><span className="muted small">{l.emp_no}</span></td>
              <td>{l.type}{l.attachment_url && <> <a href={l.attachment_url} target="_blank" rel="noopener noreferrer" title="Document">📎</a></>}</td>
              <td>{when(l)}</td><td>{fmtN(l.days)}</td>
              <td><span className={`pill ${PILL[l.status]}`}>{l.status}</span>{l.note && <><br /><span className="small muted">{l.note}</span></>}</td>
              <td className="small muted">{l.decided_at && new Date(l.decided_at).toLocaleDateString('en-MY')}{l.decided_by && <><br />{l.decided_by}</>}</td>
            </tr>
          )) : <tr><td colSpan={7} className="muted">{past ? 'None' : 'Loading…'}</td></tr>}</tbody>
        </table></div>
      </div>
      <div className={`lightbox ${zoom ? 'show' : ''}`} onClick={() => setZoom('')}>{zoom && <img src={zoom} alt="Leave document" />}</div>
    </section>
  );
}
