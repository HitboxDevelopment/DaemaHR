'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtTime, isoDay } from '@/lib/client';
import type { Emp, Stats } from './types';
import { checkinId, PUNCH_LABEL } from '@/lib/hr';
import { AlertsCard } from './AlertsCard';
import type { Alert } from '@/app/api/admin/alerts/route';

import { SitePill, FlagBadge } from './PunchBits';

const report = (id: number, day: string, anchor = '') => `/admin/employee/${id}?from=${day}&to=${day}${anchor}`;
const Name = ({ id, day, name, no }: { id: number; day: string; name: string; no: string }) =>
  <a className="name" href={report(id, day)} title="Open report"><b>{name}</b><br /><span className="muted small">{no}</span></a>;

export function Dashboard() {
  const [day, setDay] = useState(isoDay);
  const [d, setD] = useState<Stats | null>(null);
  const [emps, setEmps] = useState<Emp[]>([]);
  const [zoom, setZoom] = useState('');
  const [err, setErr] = useState('');
  const [alerts, setAlerts] = useState<Alert[] | null>(null);

  const load = useCallback(() => Promise.all([api<Stats>('/api/admin/stats?day=' + day), api<Emp[]>('/api/admin/employees'), api<Alert[]>('/api/admin/alerts')])
    .then(([s, e, a]) => { setD(s); setEmps(e); setAlerts(a); setErr(''); }).catch(e => setErr(e.message)), [day]);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  const here = new Set(d?.summary.map(s => s.emp_no));
  const absent = emps.filter(e => e.active && !here.has(e.emp_no));
  const days = Array.from({ length: 14 }, (_, i) => isoDay(new Date(Date.now() - (13 - i) * 864e5)));
  const byDay = Object.fromEntries(d?.trend.map(t => [t.day, t.n]) ?? []);
  const max = Math.max(1, d?.total ?? 0, ...days.map(k => byDay[k] || 0));

  return (
    <section className="grid">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div style={{ flex: '0 1 200px' }}><label htmlFor="day">Date</label>
          <input type="date" id="day" value={day} max={isoDay()} onChange={e => e.target.value && setDay(e.target.value)} /></div>
        <button className="btn ghost sm" onClick={load}>Refresh</button>
      </div>
      {err && <div className="msg show err">{err}</div>}
      <AlertsCard alerts={alerts} />

      <div className="grid stats">
        {[['Employees', d?.total], ['Present', d?.present], ['On duty now', d?.onDuty], ['Hours logged', d?.hours]].map(([l, n]) => (
          <div key={l} className="card stat"><div className="n">{n ?? '–'}</div><div className="l">{l}</div></div>
        ))}
      </div>

      <div className="grid two">
        <div className="card"><h3>Attendance — last 14 days</h3>
          <div className="trend">{days.map(k => (
            <div key={k} style={{ height: `${(byDay[k] || 0) / max * 100}%` }} title={`${k}: ${byDay[k] || 0}`}><span>{byDay[k] || ''}</span></div>
          ))}</div>
          <div className="trend-x">{days.map(k => <div key={k}>{+k.slice(8)}</div>)}</div>
        </div>
        <div className="card"><h3>Absent <span className="muted small">({absent.length})</span></h3>
          <div className="small" style={{ maxHeight: 170, overflow: 'auto' }}>
            {absent.length ? absent.map(e => (
              <div key={e.id} style={{ padding: '4px 0', borderBottom: '1px solid var(--line)' }}>{e.name} <span className="muted">· {e.department || e.emp_no}</span></div>
            )) : <span className="muted">{emps.length ? 'Everyone is in 🎉' : 'No employees yet — add them under Employees.'}</span>}
          </div>
        </div>
      </div>

      <div className="card"><h3>Attendance</h3><div className="table"><table>
        <thead><tr><th>Employee</th><th>Department</th><th>First in</th><th>Last out</th><th>Hours</th><th>Status</th></tr></thead>
        <tbody>{d?.summary.length ? d.summary.map(s => (
          <tr key={s.emp_no}><td><Name id={s.user_id} day={s.day} name={s.name} no={s.emp_no} /></td><td>{s.department}</td>
            <td>{s.first_in ? fmtTime(s.first_in) : '–'}</td><td>{s.last_out ? fmtTime(s.last_out) : '–'}</td><td>{s.hours}</td>
            <td><span className={`pill ${s.open != null ? 'in' : ''}`}>{s.open != null ? 'On duty' : 'Done'}</span></td></tr>
        )) : <tr><td colSpan={6} className="muted">No attendance for this date</td></tr>}</tbody>
      </table></div></div>

      <div className="card"><h3>Check-in / check-out log {!!d?.flagged && <span className="pill warn">{d.flagged} flagged</span>}</h3><div className="table"><table>
        <thead><tr><th>Photo</th><th>Employee</th><th>Type</th><th>Time</th><th>Location</th><th>Checks</th><th /></tr></thead>
        <tbody>{d?.recent.length ? d.recent.map(p => (
          <tr key={p.id}>
            <td>{p.photo_url && <img className="thumb" loading="lazy" src={p.photo_url} alt={`Selfie of ${p.name}`}
              onClick={() => setZoom(p.photo_url!)} />}</td>
            <td><Name id={p.user_id} day={p.day} name={p.name} no={p.emp_no} /></td>
            <td><span className={`pill ${p.type}`}>{PUNCH_LABEL[p.type]}</span>{p.place && <><br /><span className="small">📍 {p.place}</span></>}</td>
            <td>{fmtTime(p.ts)}<br /><span className="muted small mono">{checkinId(p.id)}</span></td>
            <td><a href={`https://maps.google.com/?q=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer">
              {p.lat.toFixed(4)}, {p.lng.toFixed(4)}</a>{p.acc != null && <span className="muted small"> ±{Math.round(p.acc)}m</span>}</td>
            <td style={{ whiteSpace: 'nowrap' }}><SitePill site={p.site} /> <FlagBadge flags={p.flags} /></td>
            <td><a className="btn ghost sm" href={report(p.user_id, p.day, `#p${p.id}`)}>Details</a></td>
          </tr>
        )) : <tr><td colSpan={7} className="muted">No activity</td></tr>}</tbody>
      </table></div></div>

      <div className={`lightbox ${zoom ? 'show' : ''}`} onClick={() => setZoom('')}>{zoom && <img src={zoom} alt="Check-in photo" />}</div>
    </section>
  );
}
