'use client';
import { useState } from 'react';
import Image from 'next/image';
import { post } from '@/lib/client';

export function LoginForm() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try {
      const { role } = await post<{ role: string }>('/api/login', { emp_no: f.get('id'), password: f.get('pw') });
      location.href = role === 'admin' ? '/admin' : '/app';
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form className="card" onSubmit={submit}>
      <Image src="/logo.png" alt="DAEMA" width={319} height={55} priority style={{ height: 34, width: 'auto', display: 'block', margin: '0 auto 18px' }} />
      <h2 style={{ textAlign: 'center' }}>Staff sign in</h2>
      <p className="muted small" style={{ textAlign: 'center', marginTop: -6 }}>Attendance &amp; HR for DAEMA employees</p>
      <div className="field"><label htmlFor="id">Employee ID</label>
        <input id="id" name="id" autoComplete="username" autoCapitalize="characters" required autoFocus /></div>
      <div className="field"><label htmlFor="pw">Password</label>
        <input id="pw" name="pw" type={show ? 'text' : 'password'} autoComplete="current-password" required /></div>
      <label className="check" style={{ margin: '0 0 14px' }}><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> <span>Show password</span></label>
      {error && <div className="msg show err" role="alert">{error}</div>}
      <button className="btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
