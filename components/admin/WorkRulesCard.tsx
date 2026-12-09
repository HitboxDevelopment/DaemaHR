'use client';
import { useEffect, useState } from 'react';
import type { Holiday, WorkRules } from '@/lib/hr';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Work start, break, working days and holidays: what "Absent", "Late" and "Actual" mean in the transactions report. */
export function WorkRulesCard({ rules, save, busy, note, full }: {
  full?: boolean; rules?: WorkRules; save: (r: WorkRules) => void; busy: boolean; note: React.ReactNode;
}) {
  const [r, setR] = useState<WorkRules | null>(null);
  useEffect(() => { if (rules) setR(rules); }, [rules]);
  if (!r) return <div className={`card ${full ? 'full' : ''}`}><h3>Working hours &amp; holidays</h3><p className="muted small">Loading…</p></div>;
  const setHoliday = (i: number, h: Partial<Holiday>) => setR({ ...r, holidays: r.holidays.map((x, j) => j === i ? { ...x, ...h } : x) });

  return (
    <div className={`card ${full ? 'full' : ''}`}>
      <h3>Working hours &amp; holidays</h3>
      <p className="muted small">Used by the Attendance Transactions report: check-ins after the start time count as <b>Late</b>, check-outs after the end time count as <b>OT</b>,
        the break is deducted from <b>Actual</b>, and working days with no check-in show as <b>Absent</b> (holidays excepted).</p>
      <div className="row field">
        <div><label htmlFor="wr-start">Work starts</label>
          <input id="wr-start" type="time" value={r.start} onChange={e => setR({ ...r, start: e.target.value })} /></div>
        <div><label htmlFor="wr-end">Work ends</label>
          <input id="wr-end" type="time" value={r.end} onChange={e => setR({ ...r, end: e.target.value })} /></div>
      </div>
      <div className="row field">
        <div><label htmlFor="wr-brk">Unpaid break (minutes)</label>
          <input id="wr-brk" type="number" min={0} max={240} inputMode="numeric" value={r.breakMin}
            onChange={e => setR({ ...r, breakMin: Number(e.target.value) })} /></div>
        <div><label htmlFor="wr-ot">Count OT from (minutes)</label>
          <input id="wr-ot" type="number" min={0} max={240} inputMode="numeric" value={r.otAfter} aria-describedby="wr-ot-help"
            onChange={e => setR({ ...r, otAfter: Number(e.target.value) })} /></div>
      </div>
      <p id="wr-ot-help" className="muted small" style={{ marginTop: -6 }}>OT is time after work ends, or all time worked on a rest day or holiday.
        Less than this many minutes isn't counted (0 = every minute).</p>
      <fieldset className="field days">
        <legend>Working days</legend>
        {DAYS.map((d, i) => (
          <label key={d}><input type="checkbox" checked={r.workDays.includes(i)}
            onChange={e => setR({ ...r, workDays: e.target.checked ? [...r.workDays, i].sort() : r.workDays.filter(x => x !== i) })} /> {d}</label>
        ))}
      </fieldset>
      <div className="field"><b className="small">Public holidays &amp; company off days</b>
        {r.holidays.map((h, i) => (
          <div key={i} className="row" style={{ marginTop: 6 }}>
            <input type="date" aria-label="Holiday date" value={h.date} onChange={e => setHoliday(i, { date: e.target.value })} style={{ flex: '0 1 170px' }} />
            <input aria-label="Holiday name" placeholder="Deepavali" maxLength={60} value={h.name} onChange={e => setHoliday(i, { name: e.target.value })} />
            <button type="button" className="btn ghost sm" aria-label={`Remove ${h.name || 'holiday'}`}
              onClick={() => setR({ ...r, holidays: r.holidays.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        ))}
        {!r.holidays.length && <p className="muted small">No holidays added yet.</p>}
      </div>
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => setR({ ...r, holidays: [...r.holidays, { date: '', name: '' }] })}>+ Add holiday</button>
        <button type="button" className="btn" disabled={busy} onClick={() => save(r)}>Save</button>
      </div>
      {note}
    </div>
  );
}
