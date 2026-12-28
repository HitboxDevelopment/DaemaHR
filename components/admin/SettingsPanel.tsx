'use client';
import { useEffect, useState } from 'react';
import { api, post } from '@/lib/client';
import { SitesCard } from './SitesCard';
import { WorkRulesCard } from './WorkRulesCard';
import type { LeaveType, WorkRules } from '@/lib/hr';
import { LeaveTypesCard } from './LeaveTypesCard';

const PRESETS = [30, 60, 90, 180, 365, 0];
const label = (d: number) => d === 0 ? 'Keep forever' : d % 365 === 0 ? `${d / 365} year${d > 365 ? 's' : ''}` : `${d} days`;

type S = { workRules: WorkRules; leaveTypes: LeaveType[]; bytes: number | null; retentionDays: number; attendanceDays: number; minAttendanceDays: number; photos: number; oldest: number | null; oldestPunch: number | null };
type Msg = { ok: boolean; text: string; at: string } | null;
type Act = (body: object, done: (r: any) => string) => Promise<void>;
const Note = ({ msg, at }: { msg: Msg; at: string }) => msg?.at === at ? <div className={`msg show ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div> : null;

/** One "keep for N days" setting: preset list plus a custom number of days, 0 = forever. */
function Retention({ id, title, help, label: what, presets, current, min, field, act, busy, warn, msg }: {
  id: string; title: string; help: React.ReactNode; label: string; presets: number[]; current?: number; min: number;
  field: 'retentionDays' | 'attendanceDays'; act: Act; busy: boolean; warn: (d: number) => string; msg: Msg;
}) {
  const [days, setDays] = useState('');
  useEffect(() => { if (current != null) setDays(String(current)); }, [current]);
  const n = Number(days), ok = Number.isInteger(n) && (n === 0 || n >= min);
  return (
    <div className="card">
      <h3>{title}</h3>
      <p className="muted small">{help}</p>
      <div className="row field">
        <div><label htmlFor={`${id}-sel`}>{what}</label>
          <select id={`${id}-sel`} value={presets.includes(n) ? days : 'custom'} onChange={e => e.target.value !== 'custom' && setDays(e.target.value)}>
            {presets.map(d => <option key={d} value={d}>{label(d)}</option>)}
            <option value="custom">Custom…</option>
          </select></div>
        <div><label htmlFor={`${id}-days`}>Days (0 = keep forever{min > 1 ? `, else at least ${min}` : ''})</label>
          <input id={`${id}-days`} type="number" min={0} inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} /></div>
      </div>
      <button className="btn" disabled={busy || !ok || n === current}
        onClick={() => (n === 0 || n > (current || Infinity) || confirm(warn(n))) && act({ [field]: n }, () => 'Saved.')}>Save</button>
      <Note msg={msg} at={field} />
    </div>
  );
}

/** Admin changes their own password; other sessions are signed out by the server. */
function PasswordCard() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const type = show ? 'text' : 'password';
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    if (f.get('next') !== f.get('again')) return setMsg({ ok: false, text: 'The new passwords do not match.' });
    setBusy(true); setMsg(null);
    try {
      await post('/api/admin/password', { current: f.get('current'), next: f.get('next') });
      form.reset();
      setMsg({ ok: true, text: 'Password changed. Other devices have been signed out.' });
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); }
    setBusy(false);
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>Admin password</h3>
      <p className="muted small">At least 10 characters. Changing it signs out every other device using this admin account.</p>
      <input type="text" name="username" autoComplete="username" value="admin" readOnly hidden />
      <div className="field"><label htmlFor="pw-cur">Current password</label>
        <input id="pw-cur" name="current" type={type} autoComplete="current-password" required /></div>
      <div className="field"><label htmlFor="pw-new">New password</label>
        <input id="pw-new" name="next" type={type} autoComplete="new-password" minLength={10} maxLength={200} required /></div>
      <div className="field"><label htmlFor="pw-again">New password again</label>
        <input id="pw-again" name="again" type={type} autoComplete="new-password" minLength={10} maxLength={200} required /></div>
      <label className="check" style={{ margin: '0 0 14px' }}><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> <span>Show passwords</span></label>
      <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
      {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</div>}
    </form>
  );
}

const CATS = [
  { key: 'work', label: 'Workplace' }, { key: 'leave', label: 'Leave' },
  { key: 'data', label: 'Data & storage' }, { key: 'account', label: 'Account' },
];

export function SettingsPanel() {
  const [cat, setCat] = useState('work');
  useEffect(() => { const h = location.hash.slice(1); if (CATS.some(c => c.key === h)) setCat(h); }, []);
  const pick = (k: string) => { setCat(k); history.replaceState(null, '', '#' + k); };
  const [s, setS] = useState<S | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api<S>('/api/admin/settings').then(setS);
  useEffect(() => { load().catch(e => setMsg({ ok: false, text: e.message, at: 'load' })); }, []);

  const act: Act = async (body, done) => {
    setBusy(true); setMsg(null);
    const at = Object.keys(body)[0];
    try { const r = await post('/api/admin/settings', body); setMsg({ ok: true, text: done(r), at }); await load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message, at }); }
    setBusy(false);
  };
  const mb = (b: number) => b < 1024 ** 3 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${(b / 1024 ** 3).toFixed(2)} GB`;
  const date = (ts: number | null | undefined) => ts ? new Date(ts).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';

  return (
    <section className="grid">
      <div className="seg" role="tablist" aria-label="Settings categories">
        {CATS.map(c => (
          <button key={c.key} role="tab" aria-selected={cat === c.key} className={cat === c.key ? 'on' : ''} onClick={() => pick(c.key)}>{c.label}</button>
        ))}
      </div>
      {msg?.at === 'load' && <div className="msg show err">Could not load settings: {msg.text}</div>}
      <div className="grid two" role="tabpanel" aria-label={CATS.find(c => c.key === cat)!.label}>
      {cat === 'work' && <>
      <SitesCard />
      <WorkRulesCard full rules={s?.workRules} busy={busy} save={r => act({ workRules: r }, () => 'Saved.')} note={<Note msg={msg} at="workRules" />} />
      </>}
      {cat === 'leave' && <>
      <LeaveTypesCard types={s?.leaveTypes} busy={busy} save={t => act({ leaveTypes: t }, () => 'Saved.')} note={<Note msg={msg} at="leaveTypes" />} />
      </>}
      {cat === 'data' && <>
      <div className="card"><h3>Photo storage</h3>
        {s?.bytes != null && <>
          <div className="clock" style={{ fontSize: '1.8rem' }}>{mb(s.bytes)} <span className="muted small">of 1 GB free plan</span></div>
          <div className="meter" role="meter" aria-label="Storage used" aria-valuemin={0} aria-valuemax={1024 ** 3} aria-valuenow={s.bytes}>
            <span style={{ width: `${Math.min(100, (s.bytes / 1024 ** 3) * 100)}%` }} /></div>
        </>}
        <div className="grid stats" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 12 }}>
          <div><div className="clock" style={{ fontSize: '1.8rem' }}>{s?.photos ?? '–'}</div><div className="muted small">Photos stored</div></div>
          <div><div className="clock" style={{ fontSize: '1.8rem' }}>{date(s?.oldest)}</div>
            <div className="muted small">Oldest photo</div></div>
        </div>
        <p className="muted small" style={{ marginTop: 12 }}>Photos are kept in a private Supabase Storage bucket and served through its CDN using links that expire after an hour.
          Each selfie is about 50 KB, so the free 1 GB holds roughly 20,000 photos.</p>
      </div>
      <div className="card">
        <h3>Clean up now</h3>
        <p className="muted small">Runs tonight's cleanup immediately, using the settings above.</p>
        <button className="btn ghost" disabled={busy || (!s?.retentionDays && !s?.attendanceDays)}
          onClick={() => confirm('Delete everything past its retention period now? This cannot be undone.') &&
            act({ cleanNow: true }, r => `Cleanup done: ${r.photosDeleted} photo${r.photosDeleted === 1 ? '' : 's'} and ${r.punchesDeleted} attendance record${r.punchesDeleted === 1 ? '' : 's'} deleted.`)}>
          {busy ? 'Working…' : 'Clean up now'}</button>
        <Note msg={msg} at="cleanNow" />
      </div>
      <Retention id="ret" title="Selfie photo retention" field="retentionDays" label="Delete photos after" presets={PRESETS} min={1}
        current={s?.retentionDays} act={act} busy={busy} msg={msg}
        help="Check-in photos older than this are deleted automatically every night (3:00 am). Attendance times, hours and locations follow the setting below."
        warn={d => `Selfie photos older than ${label(d)} will be permanently deleted tonight. Continue?`} />
      <Retention id="att" title="Attendance record retention" field="attendanceDays" label="Delete attendance records after"
        presets={[365, 730, 1095, 2190, 2555, 0]} min={s?.minAttendanceDays ?? 365} current={s?.attendanceDays} act={act} busy={busy} msg={msg}
        help={<>Check-in and check-out records (times, hours, locations and their photos) older than this are permanently deleted every night.
          Keep them at least as long as the law requires for employment and payroll records. Your choice is shown to staff in the privacy notice.
          Oldest record: <b>{date(s?.oldestPunch)}</b>.</>}
        warn={d => `Attendance records older than ${label(d)} (times, hours, locations and photos) will be permanently deleted tonight and can't be recovered. Continue?`} />
      </>}
      {cat === 'account' && <>
      <PasswordCard />
      </>}
      </div>
    </section>
  );
}
