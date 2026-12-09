'use client';
import { useState } from 'react';
import { isoDay } from '@/lib/client';

export function range(r: number | 'm' | 'pm'): [string, string] {
  const d = new Date();
  if (r === 'm') return [isoDay(new Date(d.getFullYear(), d.getMonth(), 1)), isoDay()];
  if (r === 'pm') return [isoDay(new Date(d.getFullYear(), d.getMonth() - 1, 1)), isoDay(new Date(d.getFullYear(), d.getMonth(), 0))];
  return [isoDay(new Date(Date.now() - r * 864e5)), isoDay()];
}

export function ExportPanel() {
  const [[from, to], set] = useState(() => range('m'));
  const href = (kind: string) => `/api/admin/export?kind=${kind}&from=${from}&to=${to}`;

  return (
    <section className="grid two">
      <div className="card">
        <h3>Attendance Transactions</h3>
        <p className="small muted">The monthly sheet in DAEMA's paper format: one table per employee with status, first check in,
          last check out, duration, break, actual hours and lateness. Print it, save as PDF, or download as CSV.</p>
        <a className="btn" href="/admin/transactions">Open monthly report</a>
      </div>
      <div className="card">
        <h3>Export attendance</h3>
        <div className="row field">
          <div><label htmlFor="from">From</label><input type="date" id="from" value={from} onChange={e => set([e.target.value, to])} /></div>
          <div><label htmlFor="to">To</label><input type="date" id="to" value={to} onChange={e => set([from, e.target.value])} /></div>
        </div>
        <div className="row">
          <a className="btn" href={href('hours')}>Hours summary (CSV)</a>
          <a className="btn alt" href={href('punches')}>All punches (CSV)</a>
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>
          <b>Hours summary</b>: one row per employee per day with first in, last out and total hours.<br />
          <b>All punches</b>: every check-in and check-out with GPS coordinates, map link and photo link.
        </p>
      </div>
      <div className="card"><h3>Quick ranges</h3><div className="row">
        <button className="btn ghost sm" onClick={() => set(range(0))}>Today</button>
        <button className="btn ghost sm" onClick={() => set(range(6))}>Last 7 days</button>
        <button className="btn ghost sm" onClick={() => set(range('m'))}>This month</button>
        <button className="btn ghost sm" onClick={() => set(range('pm'))}>Last month</button>
      </div></div>
    </section>
  );
}
