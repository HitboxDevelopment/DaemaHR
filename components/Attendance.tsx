'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Shell } from './Shell';
import { api, post, fmtTime } from '@/lib/client';
import { fmtDist, type SiteMatch } from '@/lib/hr';

type User = { name: string; emp_no: string; department: string };
type P = { type: 'in' | 'out'; ts: number };
type Geo = { latitude: number; longitude: number; accuracy: number; at: number };
const WEAK_GPS_M = 100;

/** Random id kept on this phone, so HR can spot one phone used to check in several people. */
function deviceId() {
  let id = localStorage.getItem('daema-device');
  if (!id) localStorage.setItem('daema-device', id = crypto.randomUUID());
  return id;
}

/** Downscale to ≤640px JPEG and stamp name + time on the photo as evidence. */
function toJpeg(src: CanvasImageSource, w: number, h: number, name: string) {
  const s = Math.min(1, 640 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = w * s; c.height = h * s;
  const x = c.getContext('2d')!;
  x.drawImage(src, 0, 0, c.width, c.height);
  x.fillStyle = 'rgba(0,0,0,.5)'; x.fillRect(0, c.height - 26, c.width, 26);
  x.fillStyle = '#fff'; x.font = '14px sans-serif';
  x.fillText(`${name} · ${new Date().toLocaleString('en-MY')}`, 8, c.height - 8);
  return c.toDataURL('image/jpeg', 0.75);
}

export function Attendance({ user }: { user: User }) {
  const [now, setNow] = useState<Date | null>(null);
  const [today, setToday] = useState<P[]>([]);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [geoErr, setGeoErr] = useState('');
  const [camOk, setCamOk] = useState<boolean | null>(null);
  const [shot, setShot] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [done, setDone] = useState<{ type: 'in' | 'out'; ts: number; photo: string; site: SiteMatch | null } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api<{ today: P[] }>('/api/me').then(d => setToday(d.today)), []);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    load().catch(e => setMsg({ text: e.message, ok: false }));

    // GPS: keep a live fix so the punch is instant
    let watch: number | undefined;
    if (!navigator.geolocation) setGeoErr('Location is not supported on this device');
    else watch = navigator.geolocation.watchPosition(
      p => { setGeo({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy, at: p.timestamp }); setGeoErr(''); },
      e => setGeoErr(e.code === 1 ? 'Location blocked — allow location access in your browser settings' : 'Unable to get location, retrying…'),
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });

    // Camera: live front camera; if unavailable we fall back to the phone's native camera picker
    let stream: MediaStream | undefined;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 } }, audio: false })
      .then(s => { stream = s; if (video.current) video.current.srcObject = s; setCamOk(true); })
      .catch(() => setCamOk(false));
    if (!navigator.mediaDevices) setCamOk(false);

    return () => { clearInterval(t); if (watch != null) navigator.geolocation.clearWatch(watch); stream?.getTracks().forEach(t => t.stop()); };
  }, [load]);

  const fromPicker = () => new Promise<string>((ok, fail) => {
    const f = file.current!;
    f.value = '';
    f.onchange = () => {
      const picked = f.files?.[0];
      if (!picked) return fail(new Error('A selfie is required'));
      const img = new Image();
      img.onload = () => { ok(toJpeg(img, img.naturalWidth, img.naturalHeight, user.name)); URL.revokeObjectURL(img.src); };
      img.onerror = () => fail(new Error('Could not read the photo'));
      img.src = URL.createObjectURL(picked);
    };
    f.click();
  });

  async function punch() {
    if (!geo) return;
    if (geo.accuracy > WEAK_GPS_M && !confirm(`Your location is only accurate to about ${fmtDist(geo.accuracy)}, so HR may see this check-in in the wrong place.\n\nFor a better fix, use your phone outdoors or near a window. Check in anyway?`)) return;
    setBusy(true); setMsg(null);
    try {
      const v = video.current;
      const photo = camOk && v?.videoWidth ? toJpeg(v, v.videoWidth, v.videoHeight, user.name) : await fromPicker();
      setShot(photo);
      const r = await post<P & { site: SiteMatch | null }>('/api/punch', { lat: geo.latitude, lng: geo.longitude, acc: geo.accuracy, photo, device: deviceId(), gpsAge: Date.now() - geo.at });
      setDone({ ...r, photo }); // full-screen confirmation covers the button, so a second tap can't undo this one
      navigator.vibrate?.([60, 40, 60]);
      await load();
    } catch (e) { setMsg({ text: (e as Error).message, ok: false }); }
    setBusy(false);
    setShot('');
  }

  const last = today.at(-1);
  const next = last?.type === 'in' ? 'out' : 'in';

  return (
    <Shell who={user.name} sub={user.department || user.emp_no} tabs={[{ key: 'att', label: 'Attendance' }]} active="att">
      <main className="wrap emp">
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
            <div>
              <div className="clock" suppressHydrationWarning>{now ? fmtTime(now) : '--:--'}</div>
              <div className="muted small">{now?.toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
            </div>
            <span className={`pill ${last?.type ?? ''}`}>
              {last ? `${last.type === 'in' ? 'Checked in' : 'Checked out'} ${fmtTime(last.ts)}` : 'Not checked in'}
            </span>
          </div>

          <div className="cam">
            <video ref={video} playsInline muted autoPlay hidden={!!shot || camOk === false} />
            {shot && <img src={shot} alt="Your selfie" />}
            {!shot && camOk && <div className="ring" />}
            {camOk === null && <div className="hint">Starting camera…</div>}
            {camOk === false && !shot && <div className="hint">Camera preview unavailable.<br />You will be asked to take a photo when you tap the button.</div>}
          </div>
          <input ref={file} type="file" accept="image/*" capture="user" hidden />

          <div className="loc">
            <span className={`dot ${geoErr ? 'bad' : !geo || geo.accuracy > WEAK_GPS_M ? '' : 'ok'}`} />
            <span>{geoErr || (!geo ? 'Getting your location…' : geo.accuracy > WEAK_GPS_M
              ? `Location is approximate (±${fmtDist(geo.accuracy)}). Use your phone or move near a window for GPS.`
              : `Location ready (±${Math.round(geo.accuracy)} m)`)}</span>
          </div>
          {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</div>}
          <button className={`btn block punch ${next === 'out' ? 'alt' : ''}`} disabled={!geo || busy} onClick={punch}>
            {busy ? 'Saving…' : next === 'in' ? 'Check In' : 'Check Out'}
          </button>
          <p className="muted small" style={{ textAlign: 'center', margin: '8px 0 0' }}>
            A selfie and your GPS location are recorded with each check-in and check-out.
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Today</h3>
          <ul className="log">
            {today.length ? today.map(p => (
              <li key={p.ts}><span className={`pill ${p.type}`}>{p.type === 'in' ? 'In' : 'Out'}</span><b>{fmtTime(p.ts)}</b></li>
            )) : <li className="muted">No records yet</li>}
          </ul>
        </div>
      </main>
      {done && (
        <div className="success" role="dialog" aria-modal="true" aria-labelledby="done-title">
          <div className="success-card">
            <div className={`tick ${done.type}`} aria-hidden="true">✓</div>
            <h2 id="done-title">{done.type === 'in' ? 'Checked in' : 'Checked out'}</h2>
            <div className="clock">{fmtTime(done.ts)}</div>
            <p className="muted small">{new Date(done.ts).toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <img src={done.photo} alt="Your check-in selfie" />
            {done.site && (done.site.inside
              ? <p><span className="pill in">At {done.site.name}</span></p>
              : <p><span className="pill warn">{fmtDist(done.site.distance)} from {done.site.name}</span><br />
                  <span className="small muted">You're outside the work area, so HR will see this as off-site.</span></p>)}
            <p>{done.type === 'in' ? 'Have a great day!' : 'Thanks, see you next time!'}</p>
            <button className="btn block punch" autoFocus onClick={() => setDone(null)}>Done</button>
          </div>
        </div>
      )}
    </Shell>
  );
}
