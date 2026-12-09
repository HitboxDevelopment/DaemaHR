'use client';
import { SearchBox } from './SearchBox';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Shell } from '../Shell';
import { TABS } from './AdminApp';
import { range } from './ExportPanel';
import { SitePill, FlagList } from './PunchBits';
import { SiteMap } from './SiteMap';
import { api, fmtTime } from '@/lib/client';
import { PUNCH_LABEL, leaveId, checkinId, deviceLabel, fmtDist, NOTICE_VERSION, type Site } from '@/lib/hr';
import type { Punch, Summary } from './types';

type Report = {
  employee: { id: number; emp_no: string; name: string; department: string; active: boolean; notice_version: string | null; notice_at: number | null };
  from: string; to: string; sites: Site[];
  summary: { daysPresent: number; hours: number; avgHours: number; avgFirstIn: string | null; missingCheckouts: number; flagged: number; offsite: number };
  days: Summary[]; punches: Punch[];
  leaves: { id: number; type: string; start_day: string; end_day: string; half: string | null; days: number; status: string; note: string | null }[];
  balances: { code: string; name: string; days: number; used: number; pending: number; left: number | null }[];
};

const fmtDay = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const shortDay = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short' });

export function EmployeeReport({ id, from: f0, to: t0 }: { id: string; from?: string; to?: string }) {
  const [[from, to], setRange] = useState<[string, string]>(() => f0 && t0 ? [f0, t0] : range('m'));
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [zoom, setZoom] = useState('');

  const load = useCallback(() => {
    setErr('');
    api<Report>(`/api/admin/employees/${id}/report?from=${from}&to=${to}`).then(d => {
      setR(d);
      history.replaceState(null, '', `?from=${from}&to=${to}${location.hash}`);
      if (location.hash) requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' }));
    }).catch(e => setErr(e.message));
  }, [id, from, to]);
  useEffect(() => { load(); }, [load]);
  // links like #p123 (one check-in) or #d2026-12-07 (one day) point into content that only exists once the report loads
  const jumped = useRef(false);
  useEffect(() => {
    if (!r || jumped.current || !location.hash) return;
    jumped.current = true;
    const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    el?.classList.add('hit'); // :target doesn't apply to elements added after the page loaded
    el?.scrollIntoView({ block: 'start' });
  }, [r]);

  const e = r?.employee, s = r?.summary;
  const punches = (r?.punches ?? []).filter(p => !onlyFlagged || p.flags.length);
  const csv = (kind: string) => `/api/admin/export?kind=${kind}&emp=${id}&from=${from}&to=${to}`;

  return (
    <Shell who="HR Admin" sub="daema.hr.hitbox.my" tabs={TABS} active="emps" onTab={k => { location.href = `/admin?tab=${k}`; }} right={<SearchBox />}>
      <section className="hero"><div className="wrap">
        <p className="no-print" style={{ textTransform: 'none', margin: '0 0 6px' }}><a href="/admin?tab=emps">← Employees</a></p>
        <h1>{e?.name ?? 'Employee report'}</h1>
        {e && <p>{e.emp_no}{e.department && ` · ${e.department}`}{!e.active && ' · Inactive'} · {fmtDay(from)} – {fmtDay(to)}</p>}
        {e && <p>{e.notice_version === NOTICE_VERSION && e.notice_at
          ? `Privacy notice accepted ${new Date(e.notice_at).toLocaleString('en-MY')}`
          : 'Has not accepted the current privacy notice yet'}</p>}
      </div></section>

      <main className="wrap grid">
        <div className="card no-print">
          <div className="row field">
            <div><label htmlFor="from">From</label><input type="date" id="from" value={from} max={to} onChange={ev => ev.target.value && setRange([ev.target.value, to])} /></div>
            <div><label htmlFor="to">To</label><input type="date" id="to" value={to} min={from} onChange={ev => ev.target.value && setRange([from, ev.target.value])} /></div>
          </div>
          <div className="row">
            <button className="btn ghost sm" onClick={() => setRange(range(6))}>Last 7 days</button>
            <button className="btn ghost sm" onClick={() => setRange(range('m'))}>This month</button>
            <button className="btn ghost sm" onClick={() => setRange(range('pm'))}>Last month</button>
            <span style={{ flex: 1 }} />
            <button className="btn ghost sm" onClick={() => print()}>Print / PDF</button>
            <a className="btn ghost sm" href={csv('hours')}>Hours CSV</a>
            <a className="btn ghost sm" href={csv('punches')}>Punches CSV</a>
          </div>
        </div>
        {err && <div className="msg show err">{err}</div>}

        <div className="grid stats">
          {([['Days present', s?.daysPresent], ['Hours worked', s?.hours], ['Average per day', s && `${s.avgHours} h`], ['Average first check-in', s?.avgFirstIn ?? '–']] as const)
            .map(([l, n]) => <div key={l} className="card stat"><div className="n">{n ?? '–'}</div><div className="l">{l}</div></div>)}
        </div>
        {s && (s.flagged > 0 || s.missingCheckouts > 0) && (
          <div className="msg show warnbox">
            {s.flagged > 0 && <><b>{s.flagged} check-in{s.flagged > 1 ? 's' : ''} flagged</b> as possibly inaccurate{s.offsite > 0 && ` (${s.offsite} off-site)`}. </>}
            {s.missingCheckouts > 0 && <><b>{s.missingCheckouts} day{s.missingCheckouts > 1 ? 's' : ''}</b> without a check-out, so their hours are incomplete.</>}
          </div>
        )}

        <div className="card"><h3>Leave</h3>
          {!!r?.leaves.length && <ul className="leaves">{r.leaves.map(l => (
            <li key={l.id}><span><b>{l.type}</b> · {shortDay(l.start_day)}{l.end_day !== l.start_day && ` – ${shortDay(l.end_day)}`}{l.half && ` (½ ${l.half.toUpperCase()})`} · {l.days} day{l.days === 1 ? '' : 's'}
              <span className="muted small mono"> {leaveId(l.id)}</span></span>
              <span className={`pill ${l.status === 'approved' ? 'in' : 'warn'}`}>{l.status === 'approved' ? 'Approved' : 'Waiting'}</span></li>
          ))}</ul>}
          {r && !r.leaves.length && <p className="muted small">No leave in this period.</p>}
          {r && <p className="muted small" style={{ marginBottom: 0 }}>This year: {r.balances.filter(b => b.days).map(b => `${b.code} ${+b.used.toFixed(1)}/${b.days}`).join(' · ')}
            {' '}<a className="no-print" href={`/admin?tab=leave&status=all`}>All leave →</a></p>}
        </div>

        <div className="card"><h3>Daily hours</h3><div className="table"><table>
          <thead><tr><th>Date</th><th>First in</th><th>Last out</th><th>Hours</th><th>Status</th></tr></thead>
          <tbody>{r?.days.length ? r.days.map(d => (
            <tr key={d.day}><td style={{ whiteSpace: 'nowrap' }}><a href={`#d${d.day}`}>{shortDay(d.day)}</a></td><td>{d.first_in ? fmtTime(d.first_in) : '–'}</td>
              <td>{d.last_out ? fmtTime(d.last_out) : '–'}</td><td>{d.hours}</td>
              <td><span className={`pill ${d.open != null ? 'warn' : ''}`}>{d.open != null ? 'No check-out' : 'Complete'}</span></td></tr>
          )) : <tr><td colSpan={5} className="muted">{r ? 'No attendance in this period' : 'Loading…'}</td></tr>}</tbody>
        </table></div></div>

        <div className="row" style={{ alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Every check-in and check-out</h3>
          <label className="no-print" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0, flex: '0 0 auto', fontSize: '.85rem' }}>
            <input type="checkbox" checked={onlyFlagged} onChange={ev => setOnlyFlagged(ev.target.checked)} style={{ width: 18, minHeight: 18 }} /> Only flagged
          </label>
        </div>
        {punches.map((p, i) => (
          <article key={p.id} id={`p${p.id}`} className={`card punch-card ${p.flags.length ? 'flagged' : ''}`}>
            {(i === 0 || punches[i - 1].day !== p.day) && <span id={`d${p.day}`} />}
            <header>
              <span className={`pill ${p.type}`}>{PUNCH_LABEL[p.type]}</span>
              <b>{fmtTime(p.ts)}</b><span className="muted">{fmtDay(p.day)}</span>
              {p.place && <b>📍 {p.place}</b>}
              <span className="muted small mono">{checkinId(p.id)}</span>
              <SitePill site={p.site} />
            </header>
            <FlagList flags={p.flags} />
            {p.note && <p className="small" style={{ margin: '0 0 10px' }}>“{p.note}”</p>}
            <div className="punch-media">
              {p.photo_url
                ? <img src={p.photo_url} alt={`Selfie at ${fmtTime(p.ts)}`} onClick={() => setZoom(p.photo_url!)} />
                : <div className="nophoto muted small">Photo deleted after the retention period</div>}
              <SiteMap sites={r!.sites} point={p} label={`Map of the ${PUNCH_LABEL[p.type].toLowerCase()} at ${fmtTime(p.ts)} with work sites`} />
            </div>
            <dl className="facts">
              <dt>Location</dt><dd><a href={`https://maps.google.com/?q=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer">{p.lat.toFixed(6)}, {p.lng.toFixed(6)}</a></dd>
              <dt>GPS accuracy</dt><dd>{p.acc != null ? `±${fmtDist(p.acc)}` : 'Not reported'}{p.gps_age != null && ` · reading ${p.gps_age < 60 ? `${p.gps_age}s` : `${Math.round(p.gps_age / 60)} min`} old`}</dd>
              <dt>Device</dt><dd title={p.ua ?? ''}>{deviceLabel(p.ua)}</dd>
              <dt>Network IP</dt><dd>{p.ip ?? '–'}</dd>
            </dl>
          </article>
        ))}
        {r && !punches.length && <p className="muted">{onlyFlagged ? 'Nothing flagged in this period.' : 'No check-ins in this period.'}</p>}
      </main>
      <div className={`lightbox ${zoom ? 'show' : ''}`} onClick={() => setZoom('')}>{zoom && <img src={zoom} alt="Check-in photo" />}</div>
    </Shell>
  );
}
