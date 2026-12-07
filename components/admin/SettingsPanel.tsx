'use client';
import { useEffect, useState } from 'react';
import { api, post } from '@/lib/client';
import { SitesCard } from './SitesCard';

const PRESETS = [30, 60, 90, 180, 365, 0];
const label = (d: number) => d === 0 ? 'Keep forever' : d % 365 === 0 ? `${d / 365} year${d > 365 ? 's' : ''}` : `${d} days`;

export function SettingsPanel() {
  const [s, setS] = useState<{ retentionDays: number; photos: number; oldest: number | null } | null>(null);
  const [days, setDays] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api('/api/admin/settings').then(d => { setS(d); setDays(String(d.retentionDays)); });
  useEffect(() => { load().catch(e => setMsg({ ok: false, text: e.message })); }, []);

  async function act(body: object, done: (r: any) => string) {
    setBusy(true); setMsg(null);
    try { const r = await post('/api/admin/settings', body); setMsg({ ok: true, text: done(r) }); await load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }
  const n = Number(days);

  return (
    <section className="grid two">
      <SitesCard />
      <div className="card">
        <h3>Selfie photo retention</h3>
        <p className="muted small">Check-in photos older than this are deleted automatically every night (3:00 am). Attendance times, hours and GPS are always kept.</p>
        <div className="row field">
          <div><label htmlFor="ret">Delete photos after</label>
            <select id="ret" value={PRESETS.includes(n) ? days : 'custom'} onChange={e => e.target.value !== 'custom' && setDays(e.target.value)}>
              {PRESETS.map(d => <option key={d} value={d}>{label(d)}</option>)}
              <option value="custom">Custom…</option>
            </select></div>
          <div><label htmlFor="days">Days (0 = keep forever)</label>
            <input id="days" type="number" min={0} max={3650} inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} /></div>
        </div>
        <div className="row">
          <button className="btn" disabled={busy || !Number.isInteger(n) || n < 0 || n === s?.retentionDays}
            onClick={() => act({ retentionDays: n }, () => 'Saved.')}>Save</button>
          <button className="btn ghost" disabled={busy || !s?.retentionDays}
            onClick={() => confirm(`Delete all selfie photos older than ${label(s!.retentionDays)} now? This cannot be undone.`) &&
              act({ cleanNow: true }, r => `Cleanup done: ${r.photosDeleted} photo${r.photosDeleted === 1 ? '' : 's'} deleted.`)}>
            {busy ? 'Working…' : 'Clean up now'}</button>
        </div>
        {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
      </div>
      <div className="card"><h3>Photo storage</h3>
        <div className="grid stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div><div className="clock" style={{ fontSize: '1.8rem' }}>{s?.photos ?? '–'}</div><div className="muted small">Photos stored</div></div>
          <div><div className="clock" style={{ fontSize: '1.8rem' }}>{s?.oldest ? new Date(s.oldest).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }) : '–'}</div>
            <div className="muted small">Oldest photo</div></div>
        </div>
        <p className="muted small" style={{ marginTop: 12 }}>Photos are kept in a private Supabase Storage bucket and served through its CDN using links that expire after an hour.
          Each selfie is about 50 KB, so the free 1 GB holds roughly 20,000 photos.</p>
      </div>
    </section>
  );
}
