'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { MY_STATES, type Holiday, type HolidaySuggestion, type WorkRules } from '@/lib/hr';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Work start, break, working days and holidays: what "Absent", "Late" and "Actual" mean in the transactions report. */
export function WorkRulesCard({ rules, save, busy, note, full }: {
  full?: boolean; rules?: WorkRules; save: (r: WorkRules) => void; busy: boolean; note: React.ReactNode;
}) {
  const [r, setR] = useState<WorkRules | null>(null);
  const [imp, setImp] = useState<{ year: number; state: string; list?: (HolidaySuggestion & { pick: boolean })[]; err?: string; busy?: boolean } | null>(null);
  useEffect(() => { if (rules) setR(rules); }, [rules]);
  if (!r) return <div className={`card ${full ? 'full' : ''}`}><h3>Working hours &amp; holidays</h3><p className="muted small">Loading…</p></div>;
  async function loadHolidays(year: number, state: string) {
    setImp({ year, state, busy: true });
    localStorage.setItem('holidayState', state);
    try {
      const have = new Set(r!.holidays.map(h => h.date));
      const { holidays } = await api<{ holidays: HolidaySuggestion[] }>(`/api/admin/holidays?year=${year}&state=${encodeURIComponent(state)}`);
      setImp({ year, state, list: holidays.map(h => ({ ...h, pick: !have.has(h.date) })) });
    } catch (e) { setImp({ year, state, err: (e as Error).message }); }
  }
  function addPicked() {
    const have = new Set(r!.holidays.map(h => h.date));
    const add = imp!.list!.filter(h => h.pick && !have.has(h.date)).map(({ date, name }) => ({ date, name }));
    setR({ ...r!, holidays: [...r!.holidays, ...add].sort((a, b) => a.date.localeCompare(b.date)) });
    setImp(null);
  }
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
        <button type="button" className="btn ghost" onClick={() => {
          const y = new Date().getFullYear(), next = new Date().getMonth() >= 10 ? y + 1 : y; // from November, next year is the useful one
          loadHolidays(next, localStorage.getItem('holidayState') || 'Selangor');
        }}>Import public holidays</button>
        <button type="button" className="btn" disabled={busy} onClick={() => save(r)}>Save</button>
      </div>
      {note}
      {imp && (
        <div className="success" role="dialog" aria-modal="true" aria-labelledby="imp-title" onClick={e => e.target === e.currentTarget && setImp(null)}>
          <div className="success-card notice imp">
            <h2 id="imp-title">Import public holidays</h2>
            <div className="row field">
              <div><label htmlFor="imp-year">Year</label>
                <select id="imp-year" value={imp.year} onChange={e => loadHolidays(Number(e.target.value), imp.state)}>
                  {[0, 1, 2].map(k => new Date().getFullYear() - 1 + k).map(y => <option key={y}>{y}</option>)}
                </select></div>
              <div><label htmlFor="imp-state">State</label>
                <select id="imp-state" value={imp.state} onChange={e => loadHolidays(imp.year, e.target.value)}>
                  {MY_STATES.map(s => <option key={s}>{s}</option>)}
                </select></div>
            </div>
            {imp.busy && <p className="muted small">Loading…</p>}
            {imp.err && <div className="msg show err" role="alert">{imp.err}</div>}
            {imp.list && (imp.list.length ? (
              <ul className="imp-list">
                {imp.list.map((h, i) => {
                  const had = r.holidays.some(x => x.date === h.date);
                  return (
                    <li key={h.date}><label>
                      <input type="checkbox" checked={h.pick} disabled={had}
                        onChange={() => setImp({ ...imp, list: imp.list!.map((x, j) => j === i ? { ...x, pick: !x.pick } : x) })} />
                      <span className="mono small">{new Date(h.date + 'T00:00Z').toLocaleDateString('en-MY', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })}</span>
                      <span>{h.name}{h.tentative && <span className="pill warn" title="Date depends on the moon sighting and may move by a day. Check it nearer the time.">tentative</span>}
                        {had && <span className="muted small"> · already added</span>}</span>
                    </label></li>
                  );
                })}
              </ul>
            ) : <p className="muted small">No public holidays found for {imp.state} in {imp.year}.</p>)}
            <p className="muted small">From Google&apos;s Malaysia holiday calendar. State rulers&apos; birthdays (e.g. the Sultan of Selangor&apos;s, 11 Dec) and
              last-minute holidays aren&apos;t included: add those by hand. Press <b>Save</b> after adding.</p>
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => setImp(null)}>Cancel</button>
              <button type="button" className="btn" disabled={!imp.list?.some(h => h.pick)} onClick={addPicked}>
                Add {imp.list?.filter(h => h.pick).length || ''} holidays</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
