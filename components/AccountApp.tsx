'use client';
import { useState } from 'react';
import { Shell } from './Shell';
import { EMP_TABS, goTab } from './LeaveApp';
import { post } from '@/lib/client';

type User = { name: string; emp_no: string; department: string; field?: boolean };

/** Employee's own account: details and password. `forced`: first sign-in (or after an HR reset), they must pick their own password. */
export function AccountApp({ user, forced }: { user: User; forced?: boolean }) {
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (f.next !== f.again) return setMsg({ ok: false, text: "The new passwords don't match" });
    setBusy(true); setMsg(null);
    try {
      await post('/api/account', { current: f.current, next: f.next });
      setF({ current: '', next: '', again: '' });
      if (forced) { location.href = '/app'; return; }
      setMsg({ ok: true, text: 'Password changed. Your other devices have been signed out.' });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const type = show ? 'text' : 'password';

  return (
    <Shell who={user.name} sub={user.department || user.emp_no} tabs={forced ? [] : EMP_TABS} active="account" onTab={goTab}>
      <main className="wrap emp grid">
        {forced && (
          <div className="card notice-strip" role="alert">
            <h3>Set your own password</h3>
            <p className="small" style={{ margin: 0 }}>You signed in with a password from HR. Choose your own before you continue, and don&apos;t share it with anyone.</p>
          </div>
        )}
        {!forced && (
          <div className="card">
            <h3>My details</h3>
            <dl className="facts">
              <dt>Name</dt><dd>{user.name}</dd>
              <dt>Employee ID</dt><dd className="mono">{user.emp_no}</dd>
              <dt>Department</dt><dd>{user.department || '–'}</dd>
              {user.field && <><dt>Type</dt><dd>Field staff</dd></>}
            </dl>
            <p className="muted small">Something wrong? Ask HR to update it.</p>
          </div>
        )}
        <form className="card" onSubmit={submit}>
          <h3>{forced ? 'New password' : 'Change password'}</h3>
          <div className="field"><label htmlFor="a-cur">{forced ? 'Password from HR' : 'Current password'}</label>
            <input id="a-cur" type={type} required autoComplete="current-password" value={f.current} onChange={set('current')} /></div>
          <div className="field"><label htmlFor="a-new">New password</label>
            <input id="a-new" type={type} required minLength={8} maxLength={200} autoComplete="new-password" value={f.next} onChange={set('next')} aria-describedby="a-help" /></div>
          <div className="field"><label htmlFor="a-again">New password again</label>
            <input id="a-again" type={type} required minLength={8} maxLength={200} autoComplete="new-password" value={f.again} onChange={set('again')} /></div>
          <p id="a-help" className="muted small" style={{ marginTop: -6 }}>At least 8 characters. A short sentence is easy to remember and hard to guess.</p>
          <label className="check" style={{ marginTop: 0 }}><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> <span>Show passwords</span></label>
          {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</div>}
          <button className="btn block" style={{ marginTop: 12 }} disabled={busy}>{busy ? 'Saving…' : forced ? 'Save and continue' : 'Change password'}</button>
          {!forced && <p className="muted small" style={{ marginTop: 8 }}>Forgot your current password? Ask HR to reset it.</p>}
        </form>
      </main>
    </Shell>
  );
}
