'use client';
import { useEffect, useState } from 'react';
import { Shell } from '../Shell';
import { TABS } from './AdminApp';
import { SearchBox } from './SearchBox';
import { api, post } from '@/lib/client';

type Bal = { code: string; name: string; days: number; default: number; custom: boolean; used: number; pending: number; left: number | null };
type E = { id: number; emp_no: string; name: string; department: string; active: boolean; field: boolean; leave?: Bal[] };
const fmtN = (n: number) => String(+n.toFixed(1));
const BLANK = { emp_no: '', name: '', department: '', active: true, field: false };

/** Add an employee (no id) or edit one: details, field staff, active, and password reset. */
export function EmployeeForm({ id }: { id?: string }) {
  const [e, setE] = useState<Omit<E, 'id'> | null>(id ? null : BLANK);
  const [saved, setSaved] = useState<E | null>(null); // as stored, for the heading and change detection
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; pw?: string; newId?: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(''); // typed employee ID to confirm deletion
  const [quota, setQuota] = useState<Record<string, string>>({}); // per-type days as typed; '' = company default
  const [qMsg, setQMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (id) api<E>(`/api/admin/employees/${id}`).then(x => {
      setSaved(x); setE(x);
      setQuota(Object.fromEntries((x.leave ?? []).map(b => [b.code, b.custom ? String(b.days) : ''])));
      if (location.hash === '#delete') setTimeout(() => document.getElementById('delete')?.scrollIntoView({ block: 'center' }), 50); // rendered after load
    }).catch(err => setMsg({ ok: false, text: (err as Error).message }));
  }, [id]);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!e) return;
    if (id && saved?.active && !e.active && !confirm(`Deactivate ${e.name}? They will be signed out and can't sign in until reactivated.`)) return;
    setBusy(true); setMsg(null);
    try {
      if (id) {
        await post(`/api/admin/employees/${id}`, e);
        setSaved({ ...saved!, ...e });
        setMsg({ ok: true, text: 'Saved.' });
      } else {
        const r = await post<{ id: number; emp_no: string; name: string; password: string | null }>('/api/admin/employees', { ...e, password: pw });
        setMsg({ ok: true, text: `${r.name} (${r.emp_no}) added.`, pw: r.password ?? undefined, newId: r.id });
        setE(BLANK); setPw('');
      }
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); }
    setBusy(false);
  }

  async function resetPw(generate: boolean) {
    if (!generate && pw.length < 6) return setMsg({ ok: false, text: 'Password must be at least 6 characters' });
    if (!confirm(`Reset ${saved!.name}'s password? They will be signed out on every device.`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await post<{ password: string | null }>(`/api/admin/employees/${id}`, { password: generate ? true : pw });
      setPw('');
      setMsg({ ok: true, text: 'Password reset. They will be asked to choose their own when they next sign in.', pw: r.password ?? undefined });
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); }
    setBusy(false);
  }

  async function saveQuota() {
    setBusy(true); setQMsg(null);
    try {
      await post(`/api/admin/employees/${id}`, { leaveQuota: quota });
      const x = await api<E>(`/api/admin/employees/${id}`);
      setSaved(s => s && { ...s, leave: x.leave });
      setQuota(Object.fromEntries((x.leave ?? []).map(b => [b.code, b.custom ? String(b.days) : ''])));
      setQMsg({ ok: true, text: 'Leave entitlement saved.' });
    } catch (err) { setQMsg({ ok: false, text: (err as Error).message }); }
    setBusy(false);
  }

  async function remove() {
    if (!confirm(`Permanently delete ${saved!.name}? This can't be undone.`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ punches: number; files: number }>(`/api/admin/employees/${id}`, { method: 'DELETE', body: JSON.stringify({ confirm: del }) });
      alert(`${saved!.name} deleted, with ${r.punches} check-ins and ${r.files} photos and documents.`);
      location.href = '/admin?tab=emps';
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); setBusy(false); }
  }

  const set = (k: keyof typeof BLANK) => (ev: React.ChangeEvent<HTMLInputElement>) =>
    setE({ ...e!, [k]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value });
  const changed = !!(id && saved && e && (Object.keys(BLANK) as (keyof typeof BLANK)[]).some(k => e[k] !== saved[k]));

  return (
    <Shell who="HR Admin" sub="daema.hr.hitbox.my" tabs={TABS} active="emps" onTab={k => { location.href = `/admin?tab=${k}`; }} right={<SearchBox />}>
      <section className="hero"><div className="wrap">
        <p style={{ textTransform: 'none', margin: '0 0 6px' }}><a href="/admin?tab=emps">← Employees</a></p>
        <h1>{id ? (saved ? `Edit ${saved.name}` : 'Edit employee') : 'Add employee'}</h1>
        {saved && <p>{saved.emp_no}{saved.department && ` · ${saved.department}`} · <a href={`/admin/employee/${saved.id}`} style={{ color: 'inherit' }}>Attendance report →</a></p>}
      </div></section>

      <main className="wrap emp-form">
        {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="status">
          {msg.text}{msg.pw && <> Their password is <b style={{ userSelect: 'all', fontFamily: 'monospace' }}>{msg.pw}</b>. Give it to them now; it can&apos;t be shown again. They choose their own on first sign-in.</>}
          {msg.newId && <> <a href={`/admin/employee/${msg.newId}/edit`}>Edit</a> · <a href="/admin?tab=emps">Back to employees</a></>}
        </div>}
        {!e ? <p className="muted">Loading…</p> : (
          <form className="card" onSubmit={submit}>
            <h3>Details</h3>
            <div className="row field">
              <div><label htmlFor="f-id">Employee ID</label>
                <input id="f-id" required maxLength={32} autoCapitalize="characters" value={e.emp_no} onChange={set('emp_no')} aria-describedby={id ? 'f-id-help' : undefined} /></div>
              <div><label htmlFor="f-dept">Department</label><input id="f-dept" maxLength={100} value={e.department} onChange={set('department')} /></div>
            </div>
            {id && <p id="f-id-help" className="muted small" style={{ marginTop: -6 }}>They sign in with this ID, so tell them if you change it.</p>}
            <div className="field"><label htmlFor="f-name">Full name</label><input id="f-name" required maxLength={100} value={e.name} onChange={set('name')} /></div>
            {!id && <div className="field"><label htmlFor="f-pw">Password</label>
              <input id="f-pw" minLength={6} autoComplete="new-password" value={pw} onChange={ev => setPw(ev.target.value)} placeholder="Leave blank to generate one" /></div>}

            <label className="check"><input type="checkbox" checked={e.field} onChange={set('field')} />
              <span><b>Field staff</b><br /><span className="muted small">For sales and others who work away from the office: no off-site warnings, and a Checkpoint button to log shop and customer visits.</span></span></label>
            {id && <label className="check"><input type="checkbox" checked={e.active} onChange={set('active')} />
              <span><b>Active</b><br /><span className="muted small">Inactive staff can&apos;t sign in. Their records stay for reports.</span></span></label>}

            <div className="row" style={{ marginTop: 14 }}>
              <a className="btn ghost" href="/admin?tab=emps">{id ? 'Back' : 'Cancel'}</a>
              <button className="btn" disabled={busy || (!!id && !changed)}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add employee'}</button>
            </div>
          </form>
        )}

        {id && saved?.leave && (
          <div className="card">
            <h3>Leave entitlement</h3>
            <p className="muted small">Days per year for {saved.name}. Leave a box empty to use the company default from Settings → Leave.</p>
            <div className="table"><table className="quota">
              <thead><tr><th>Type</th><th>Days a year</th><th>Used</th><th>Waiting</th><th>Left</th></tr></thead>
              <tbody>{saved.leave.map(b => (
                <tr key={b.code}>
                  <td><b>{b.code}</b> <span className="muted small">{b.name}</span></td>
                  <td><input type="number" min={0} max={366} step={0.5} inputMode="decimal" aria-label={`${b.name} days a year`} value={quota[b.code] ?? ''}
                    placeholder={b.default ? `${b.default} (default)` : 'No limit'} onChange={ev => setQuota({ ...quota, [b.code]: ev.target.value })} /></td>
                  <td>{fmtN(b.used)}</td><td>{b.pending ? fmtN(b.pending) : '–'}</td>
                  <td>{b.left == null ? 'No limit' : <b className={b.left < 0 ? 'bad-text' : ''}>{fmtN(b.left)}</b>}</td>
                </tr>
              ))}</tbody>
            </table></div>
            <p className="muted small">0 means no yearly limit, the same as in Settings. Used and waiting are for this year.</p>
            {qMsg && <div className={`msg show ${qMsg.ok ? 'ok' : 'err'}`} role="status">{qMsg.text}</div>}
            <div className="row">
              <a className="btn ghost" href={`/admin?tab=leave&log=${saved.id}`}>Log leave for {saved.name.split(' ')[0]}</a>
              <button type="button" className="btn" disabled={busy} onClick={saveQuota}>Save entitlement</button>
            </div>
          </div>
        )}

        {id && saved && (
          <div className="card">
            <h3>Reset password</h3>
            <p className="muted small">Signs them out on every device. Use this when someone forgets their password.</p>
            <div className="row field">
              <div><label htmlFor="f-newpw">New password</label>
                <input id="f-newpw" minLength={6} autoComplete="new-password" value={pw} onChange={ev => setPw(ev.target.value)} placeholder="At least 6 characters" /></div>
            </div>
            <div className="row">
              <button type="button" className="btn ghost" disabled={busy} onClick={() => resetPw(true)}>Generate a password</button>
              <button type="button" className="btn" disabled={busy || pw.length < 6} onClick={() => resetPw(false)}>Set this password</button>
            </div>
          </div>
        )}

        {id && saved && !saved.active && (
          <div className="card danger" id="delete">
            <h3>Delete employee</h3>
            <p className="small">Permanently deletes <b>{saved.name}</b> and everything about them: check-ins, selfies, checkpoints, leave and medical documents.
              They disappear from all reports, including past months. <b>This can&apos;t be undone.</b></p>
            <p className="muted small">To keep their history for payroll or records, leave them inactive instead. Export their attendance first if you need a copy.</p>
            <div className="field"><label htmlFor="f-del">Type their employee ID (<span className="mono">{saved.emp_no}</span>) to confirm</label>
              <input id="f-del" autoComplete="off" value={del} onChange={ev => setDel(ev.target.value)} /></div>
            <button type="button" className="btn danger" disabled={busy || del.trim() !== saved.emp_no} onClick={remove}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
          </div>
        )}
      </main>
    </Shell>
  );
}
