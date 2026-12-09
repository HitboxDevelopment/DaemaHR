'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { leaveDays, type WorkRules } from '@/lib/hr';
import type { Emp } from './types';

type Bal = { code: string; name: string; days: number; used: number; pending: number; left: number | null };
const fmtN = (n: number) => String(+n.toFixed(1));

/** HR records leave for an employee (paper form, phone call, sick day): saved as approved straight away. */
export function LogLeave({ rules, onDone, onClose, preset }: { rules: WorkRules | null; onDone: () => void; onClose: () => void; preset?: number }) {
  const [emps, setEmps] = useState<Emp[]>([]);
  const [f, setF] = useState({ user_id: preset ? String(preset) : '', type: '', from: '', to: '', half: '', reason: '' });
  const [bal, setBal] = useState<Bal[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<Emp[]>('/api/admin/employees').then(l => setEmps(l.filter(e => e.active || String(e.id) === f.user_id))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setBal(null);
    if (f.user_id) api<{ leave: Bal[] }>(`/api/admin/employees/${f.user_id}`).then(x => { setBal(x.leave); setF(v => ({ ...v, type: v.type || x.leave[0]?.code || '' })); });
  }, [f.user_id]);

  const set = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF(v => ({ ...v, [k]: ev.target.value, ...(k === 'from' && (!v.to || v.to < ev.target.value) ? { to: ev.target.value } : {}) }));
  const one = f.from && f.from === f.to;
  const days = rules && f.from && f.to && f.from <= f.to ? leaveDays(f.from, f.to, one && f.half ? f.half as 'am' | 'pm' : null, rules) : null;
  const b = bal?.find(x => x.code === f.type);

  async function submit(ev: React.FormEvent, force = false) {
    ev.preventDefault();
    setBusy(true); setErr('');
    const r = await fetch('/api/admin/leave', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ log: { ...f, user_id: Number(f.user_id), half: one ? f.half || null : null }, force }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.status === 422 && confirm(`${d.error}.\n\nLog it anyway? Their balance will go below zero.`)) return submit(ev, true);
    if (!r.ok) return setErr(r.status === 422 ? '' : d.error || 'Something went wrong');
    onDone();
  }

  return (
    <div className="success" role="dialog" aria-modal="true" aria-labelledby="log-title" onClick={e => e.target === e.currentTarget && onClose()}>
      <form className="success-card notice imp" onSubmit={submit}>
        <h2 id="log-title">Log leave</h2>
        <p className="muted small">For leave agreed outside the app, such as a paper form or a sick call. It&apos;s saved as approved, marked &quot;Logged by HR&quot;.</p>
        <div className="field"><label htmlFor="lg-emp">Employee</label>
          <select id="lg-emp" required value={f.user_id} onChange={set('user_id')}>
            <option value="">Choose…</option>
            {emps.map(e => <option key={e.id} value={e.id}>{e.emp_no} · {e.name}</option>)}
          </select></div>
        {bal && <>
          <div className="field"><label htmlFor="lg-type">Type</label>
            <select id="lg-type" required value={f.type} onChange={set('type')}>
              {bal.map(x => <option key={x.code} value={x.code}>{x.code} · {x.name}{x.left != null ? ` (${fmtN(x.left)} left)` : ''}</option>)}
            </select></div>
          <div className="row field">
            <div><label htmlFor="lg-from">First day</label><input id="lg-from" type="date" required value={f.from} onChange={set('from')} /></div>
            <div><label htmlFor="lg-to">Last day</label><input id="lg-to" type="date" required min={f.from} value={f.to} onChange={set('to')} /></div>
          </div>
          {one && <div className="field"><label htmlFor="lg-half">Length</label>
            <select id="lg-half" value={f.half} onChange={set('half')}>
              <option value="">Full day</option><option value="am">Morning only</option><option value="pm">Afternoon only</option>
            </select></div>}
          <div className="field"><label htmlFor="lg-reason">Reason or note <span className="muted">(optional)</span></label>
            <textarea id="lg-reason" rows={2} maxLength={500} value={f.reason} onChange={set('reason')} placeholder="e.g. MC from Klinik Kesihatan, called in at 8am" /></div>
          {days != null && <p className="small"><b>{fmtN(days)} working day{days === 1 ? '' : 's'}</b>
            {b?.left != null && <span className="muted"> · {fmtN(b.left - days)} {b.name} left after this</span>}
            {days === 0 && <span className="muted"> · all rest days or holidays</span>}</p>}
        </>}
        {err && <div className="msg show err" role="alert">{err}</div>}
        <div className="row">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy || !bal || !days}>{busy ? 'Saving…' : 'Log leave'}</button>
        </div>
      </form>
    </div>
  );
}
