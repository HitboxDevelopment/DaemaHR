'use client';
import { useEffect, useState } from 'react';
import { api, post } from '@/lib/client';
import type { Site } from '@/lib/hr';
import { SiteMap } from './SiteMap';

type Row = { name: string; coords: string; radius: string };
const toRow = (s: Site): Row => ({ name: s.name, coords: `${s.lat}, ${s.lng}`, radius: String(s.radius) });
const toSite = (r: Row) => {
  const [lat, lng] = r.coords.split(',').map(v => Number(v.trim()));
  return { name: r.name, lat, lng, radius: Number(r.radius) };
};
const drawable = (s: Site) => [s.lat, s.lng, s.radius].every(Number.isFinite) && Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180 && s.radius > 0;

/** Admin editor for work sites (geofences) that check-ins are matched against. */
export function SitesCard() {
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0); // site the map click moves

  const [loaded, setLoaded] = useState(false); // never save before the saved sites are on screen, or Save would wipe them
  useEffect(() => {
    api<{ sites: Site[] }>('/api/admin/settings')
      .then(d => { setRows(d.sites.map(toRow)); setLoaded(true); })
      .catch(e => setMsg({ ok: false, text: `Could not load the saved sites: ${e.message}` }));
  }, []);
  const set = (i: number, k: keyof Row, v: string) => setRows(rs => rs.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const add = (coords = '') => { setRows(rs => [...rs, { name: '', coords, radius: '150' }]); setSel(rows.length); };
  const shown = rows.map((r, i) => ({ s: toSite(r), i })).filter(x => drawable(x.s));
  const pickOnMap = (lat: number, lng: number) => rows[sel] ? set(sel, 'coords', `${lat}, ${lng}`) : add(`${lat}, ${lng}`);

  function here(i: number) {
    navigator.geolocation.getCurrentPosition(
      p => set(i, 'coords', `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`),
      () => setMsg({ ok: false, text: 'Could not get your location. Paste coordinates from Google Maps instead.' }),
      { enableHighAccuracy: true, timeout: 20000 });
  }

  async function save() {
    setBusy(true); setMsg(null);
    try { await post('/api/admin/settings', { sites: rows.map(toSite) }); setMsg({ ok: true, text: 'Work sites saved.' }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  return (
    <div className="card" style={{ gridColumn: '1 / -1' }}>
      <h3>Work sites</h3>
      <p className="muted small">Check-ins are matched to the nearest site. Anything outside every site's radius is flagged <b>Off-site</b> on the dashboard, in reports and exports.
        Click the map to move the selected site (red), or paste coordinates from Google Maps.</p>
      <SiteMap sites={shown.map(x => ({ ...x.s, name: x.s.name || `Site ${x.i + 1}` }))} hot={shown.some(x => x.i === sel) ? shown.findIndex(x => x.i === sel) : undefined}
        onPick={pickOnMap} label="Map of work sites. Click to place the selected site." />
      {rows.map((r, i) => (
        <div key={i} className={`row field site-row ${i === sel ? 'on' : ''}`} onFocus={() => setSel(i)} onClick={() => setSel(i)}>
          <div><label htmlFor={`s-n${i}`}>Name</label><input id={`s-n${i}`} value={r.name} maxLength={60} placeholder="HQ" onChange={e => set(i, 'name', e.target.value)} /></div>
          <div style={{ flexBasis: 240 }}><label htmlFor={`s-c${i}`}>Coordinates (lat, lng)</label>
            <input id={`s-c${i}`} value={r.coords} placeholder="3.0738, 101.5183" inputMode="decimal" onChange={e => set(i, 'coords', e.target.value)} /></div>
          <div style={{ flexBasis: 110 }}><label htmlFor={`s-r${i}`}>Radius (m)</label>
            <input id={`s-r${i}`} value={r.radius} type="number" min={10} max={5000} inputMode="numeric" onChange={e => set(i, 'radius', e.target.value)} /></div>
          <button type="button" className="btn ghost sm" onClick={() => here(i)}>Use my location</button>
          <button type="button" className="btn ghost sm" aria-label={`Remove ${r.name || 'site'}`} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => add()}>+ Add site</button>
        <button type="button" className="btn" onClick={save} disabled={busy || !loaded}>{busy ? 'Saving…' : 'Save sites'}</button>
      </div>
      {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
    </div>
  );
}
