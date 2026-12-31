'use client';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from './Shell';
import { api, post } from '@/lib/client';
import { leaveDays, leaveId, type LeaveType, type WorkRules } from '@/lib/hr';

export const EMP_TABS = [{ key: 'att', label: 'Attendance' }, { key: 'leave', label: 'Apply Leave' }, { key: 'account', label: 'Account' }];
export const goTab = (k: string) => { location.href = k === 'att' ? '/app' : `/app?tab=${k}`; };

type Balance = LeaveType & { used: number; pending: number; left: number | null };
type Leave = { id: number; type: string; start_day: string; end_day: string; half: 'am' | 'pm' | null; days: number; reason: string;
  attachment: boolean; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; note: string | null };
type Data = { balances: Balance[]; years: Record<string, Balance[]>; leaves: Leave[]; rules: WorkRules; today: string };

const STATUS = { pending: ['Waiting for HR', 'warn'], approved: ['Approved', 'in'], rejected: ['Rejected', 'bad'], cancelled: ['Cancelled', ''] };
const fmtDay = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtN = (n: number) => String(+n.toFixed(1));

/** Phone photo of an MC or letter → JPEG ≤1600px, small enough to upload and still readable. */
function docJpeg(f: File) {
  return new Promise<string>((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = img.naturalWidth * s; c.height = img.naturalHeight * s;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => fail(new Error('Could not read that photo. Take a photo of the document instead.'));
    img.src = URL.createObjectURL(f);
  });
}

export function LeaveApp({ user }: { user: { name: string; emp_no: string; department: string } }) {
  const [d, setD] = useState<Data | null>(null);
  const [type, setType] = useState('');
  const [[from, to], setRange] = useState(['', '']);
  const [half, setHalf] = useState<'' | 'am' | 'pm'>('');
  const [reason, setReason] = useState('');
  const [doc, setDoc] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(() => api<Data>('/api/leave').then(x => { setD(x); setType(t => t || x.balances[0]?.code || ''); })
    .catch(e => setMsg({ text: e.message, ok: false })), []);
  useEffect(() => { load(); }, [load]);

  const year = d?.years[from.slice(0, 4)] ? from.slice(0, 4) : d?.today.slice(0, 4); // the year the leave starts in, once picked
  const bal = d?.years[year!];
  const t = bal?.find(b => b.code === type);
  const days = d && from && to && from <= to ? leaveDays(from, to, from === to && half ? half : null, d.rules) : 0;
  const over = t?.left != null && days > t.left;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await post<{ id: number }>('/api/leave', { type, from, to, half: from === to && half ? half : null, reason, attachment: doc || undefined });
      setMsg({ text: `Sent to HR. Your reference is ${leaveId(r.id)}.`, ok: true });
      setRange(['', '']); setHalf(''); setReason(''); setDoc('');
      await load();
    } catch (err) { setMsg({ text: (err as Error).message, ok: false }); }
    setBusy(false);
  }
  async function cancel(l: Leave) {
    if (!confirm(`Cancel your ${l.type} leave from ${fmtDay(l.start_day)}?`)) return;
    try { await post('/api/leave', { cancel: l.id }); await load(); } catch (err) { setMsg({ text: (err as Error).message, ok: false }); }
  }

  return (
    <Shell who={user.name} sub={user.department || user.emp_no} tabs={EMP_TABS} active="leave" onTab={goTab}>
      <main className="wrap emp grid">
        <div className="card">
          <h3>Leave left {year === d?.today.slice(0, 4) ? 'this year' : `in ${year}`}</h3>
          <div className="bal">{bal?.map(b => (
            <div key={b.code} className={b.code === type ? 'on' : ''} onClick={() => setType(b.code)}>
              <b>{b.left == null ? '–' : fmtN(b.left)}</b><span>{b.name}</span>
              <small className="muted">{b.days ? `of ${b.days}` : 'no limit'}{b.pending ? ` · ${fmtN(b.pending)} waiting` : ''}</small>
            </div>
          )) ?? <p className="muted">Loading…</p>}</div>
        </div>

        <form className="card" onSubmit={submit}>
          <h3>Apply for leave</h3>
          <div className="field"><label htmlFor="lv-type">Type of leave</label>
            <select id="lv-type" value={type} onChange={e => setType(e.target.value)} required>
              {d?.balances.map(b => <option key={b.code} value={b.code}>{b.name} ({b.code})</option>)}
            </select></div>
          <div className="row field">
            <div><label htmlFor="lv-from">First day</label>
              <input id="lv-from" type="date" required value={from} onChange={e => setRange([e.target.value, !to || to < e.target.value ? e.target.value : to])} /></div>
            <div><label htmlFor="lv-to">Last day</label>
              <input id="lv-to" type="date" required min={from} value={to} onChange={e => setRange([from, e.target.value])} /></div>
          </div>
          {from && from === to && (
            <div className="field"><label htmlFor="lv-half">How long</label>
              <select id="lv-half" value={half} onChange={e => setHalf(e.target.value as '' | 'am' | 'pm')}>
                <option value="">Full day</option><option value="am">Half day, morning</option><option value="pm">Half day, afternoon</option>
              </select></div>
          )}
          {from && to && (
            <p className={`small ${over || !days ? 'warn-text' : 'muted'}`} role="status">
              {!days ? 'These are all rest days or holidays, so no leave is needed.'
                : `${fmtN(days)} working day${days === 1 ? '' : 's'}${over ? `, but you only have ${fmtN(t!.left!)} left in ${year}` : ''}. Rest days and public holidays are not counted.`}
            </p>
          )}
          <div className="field"><label htmlFor="lv-reason">Reason <span className="muted">(optional)</span></label>
            <textarea id="lv-reason" rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)}
              placeholder={type === 'MC' ? 'e.g. fever, clinic visit' : 'e.g. family trip'} /></div>
          <div className="field"><label htmlFor="lv-doc">{t?.doc ? 'Photo of your MC or document' : 'Supporting document'} <span className="muted">(optional, photo)</span></label>
            <input id="lv-doc" type="file" accept="image/*" onChange={async e => {
              const f = e.target.files?.[0];
              if (!f) return setDoc('');
              try { setDoc(await docJpeg(f)); } catch (err) { setMsg({ text: (err as Error).message, ok: false }); e.target.value = ''; }
            }} />
            {doc && <img src={doc} alt="Document to upload" className="doc-preview" />}
            {t?.doc && !doc && <p className="muted small">HR usually needs this for {t.name.toLowerCase()}. You can still apply now.</p>}
          </div>
          {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</div>}
          <button className="btn block" disabled={busy || !days || over || !type}>{busy ? 'Sending…' : 'Send to HR'}</button>
        </form>

        <div className="card">
          <h3>My leave</h3>
          {d && !d.leaves.length && <p className="muted">No applications yet.</p>}
          <ul className="leaves">{d?.leaves.map(l => (
            <li key={l.id}>
              <div>
                <b>{l.type}</b> · {fmtDay(l.start_day)}{l.end_day !== l.start_day && ` – ${fmtDay(l.end_day)}`}
                {l.half && ` (${l.half === 'am' ? 'morning' : 'afternoon'})`}
                <br /><span className="muted small">{fmtN(l.days)} day{l.days === 1 ? '' : 's'} · <span className="mono">{leaveId(l.id)}</span>{l.attachment && ' · 📎'}</span>
                {l.note && <><br /><span className="small">HR: {l.note}</span></>}
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className={`pill ${STATUS[l.status][1]}`}>{STATUS[l.status][0]}</span>
                {(l.status === 'pending' || (l.status === 'approved' && d.today < l.start_day)) &&
                  <><br /><button type="button" className="linkbtn small" onClick={() => cancel(l)}>Cancel</button></>}
              </div>
            </li>
          ))}</ul>
        </div>
      </main>
    </Shell>
  );
}
