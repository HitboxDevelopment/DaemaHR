'use client';

export async function api<T = any>(url: string, opts: RequestInit = {}): Promise<T> {
  const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...opts.headers } });
  if (r.status === 401 && url !== '/api/login') { location.href = '/'; throw new Error('Session expired'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong');
  return d;
}
export const post = <T = any>(url: string, body: unknown) => api<T>(url, { method: 'POST', body: JSON.stringify(body) });
export const fmtTime = (ts: number | Date) => new Date(ts).toLocaleTimeString('en-MY', { hour: '2-digit', minute: '2-digit' });
export const isoDay = (d: Date = new Date()) => d.toLocaleDateString('en-CA');
export async function signOut() { await fetch('/api/logout', { method: 'POST' }); location.href = '/'; }
export const csvHref = (rows: string[][]) =>
  'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.map(r => r.map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n'));
