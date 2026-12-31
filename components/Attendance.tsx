'use client';
import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { Shell } from './Shell';
import { EMP_TABS, goTab } from './LeaveApp';
import { api, post, fmtTime, signOut } from '@/lib/client';
import { cameraProblem, checkinId, fmtDist, NOTICE_VERSION, type PunchType, type SiteMatch } from '@/lib/hr';

type User = { name: string; emp_no: string; department: string; field?: boolean };
type P = { id: number; type: PunchType; ts: number; place?: string | null };
const LABEL = { in: 'In', out: 'Out', checkpoint: 'Checkpoint' };
type Geo = { latitude: number; longitude: number; accuracy: number; at: number };
const WEAK_GPS_M = 100;
const ASKED_KEY = 'daema-sensors'; // set once this phone has been through the notice, so the OS prompts aren't sprung on anyone
const READ_SECONDS = { notice: 10, device: 4 }; // button stays locked so people read before the OS permission prompt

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

/** Chrome's own permission buttons, where the browser has them. After someone taps Block, Chrome ignores normal requests,
 *  but tapping one of these brings its Allow popup back. (Not <usermedia>: it wants the microphone too, which this site blocks.) */
const canReask = (k: 'cam' | 'geo') => (k === 'cam' ? 'HTMLCameraElement' : 'HTMLGeolocationElement') in window;
const ReaskButton = ({ k }: { k: 'cam' | 'geo' }) => createElement(k === 'cam' ? 'camera' : 'geolocation', { className: 'reask' });

export function Attendance({ user }: { user: User }) {
  const [now, setNow] = useState<Date | null>(null);
  const [today, setToday] = useState<P[]>([]);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [geoErr, setGeoErr] = useState('');
  const [camOk, setCamOk] = useState<boolean | null>(null);
  const [camErr, setCamErr] = useState('');
  const [denied, setDenied] = useState({ cam: false, geo: false }); // permissions refused by the person, browser or phone
  const [askAgain, setAskAgain] = useState(true); // false after "Not now", until they next need the permission
  const [shot, setShot] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [done, setDone] = useState<{ checkinId: string; type: PunchType; ts: number; photo: string; site: SiteMatch | null; place?: string | null } | null>(null);
  const [cp, setCp] = useState<{ place: string; note: string } | null>(null); // checkpoint form, field staff only
  const [gate, setGate] = useState<'notice' | 'device' | null>(null);
  const [wait, setWait] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const stopSensors = useRef(() => {});
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api<{ today: P[]; noticeAcked: boolean }>('/api/me').then(d => { setToday(d.today); return d; }), []);

  // Live front camera; if unavailable we say why and fall back to the phone's native camera picker
  const startCamera = useCallback(async () => {
    setCamOk(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 } }, audio: false });
      stream.current?.getTracks().forEach(t => t.stop());
      stream.current = s;
      if (video.current) video.current.srcObject = s;
      setCamOk(true);
      setDenied(x => ({ ...x, cam: false }));
    } catch (e) {
      const why = navigator.mediaDevices ? (e as Error).name : 'Unsupported';
      setCamErr(cameraProblem(why)); setCamOk(false);
      if (why === 'NotAllowedError') { setDenied(x => ({ ...x, cam: true })); setAskAgain(true); }
    }
  }, []);

  const startSensors = useCallback(() => {
    // GPS: keep a live fix so the punch is instant
    let watch: number | undefined;
    if (!navigator.geolocation) setGeoErr('Location is not supported on this device');
    else watch = navigator.geolocation.watchPosition(
      p => { setGeo({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy, at: p.timestamp }); setGeoErr(''); setDenied(x => x.geo ? { ...x, geo: false } : x); },
      e => {
        setGeoErr(e.code === 1 ? 'Location blocked — allow location access in your browser settings' : 'Unable to get location, retrying…');
        if (e.code === 1) { setGeo(null); setDenied(x => ({ ...x, geo: true })); setAskAgain(true); }
      },
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });

    startCamera();

    stopSensors.current = () => { if (watch != null) navigator.geolocation.clearWatch(watch); stream.current?.getTracks().forEach(t => t.stop()); };
  }, [startCamera]);

  // Allowed after a refusal, by Chrome's button or in the settings: start again without a reload
  useEffect(() => {
    const names = [denied.cam && 'camera', denied.geo && 'geolocation'].filter(Boolean) as PermissionName[];
    const seen: PermissionStatus[] = [];
    let gone = false;
    for (const name of names) navigator.permissions?.query({ name }).then(p => {
      if (gone) return;
      seen.push(p);
      p.onchange = () => { if (p.state === 'granted') { stopSensors.current(); startSensors(); } };
    }).catch(() => {}); // browser can't report this one; the reload button still works
    return () => { gone = true; seen.forEach(p => { p.onchange = null; }); };
  }, [denied, startSensors]);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    // Privacy notice first (once per notice version), then explain before the OS asks for camera and location (once per phone).
    load().then(d => {
      const g = !d.noticeAcked ? 'notice' : localStorage.getItem(ASKED_KEY) ? null : 'device';
      setGate(g);
      if (!g) startSensors();
    }).catch(e => setMsg({ text: e.message, ok: false }));
    return () => { clearInterval(t); stopSensors.current(); };
  }, [load, startSensors]);

  useEffect(() => {
    if (!gate) return;
    setWait(READ_SECONDS[gate]);
    const t = setInterval(() => setWait(w => Math.max(w - 1, 0)), 1000);
    return () => clearInterval(t);
  }, [gate]);

  async function allow() {
    try { if (gate === 'notice') await post('/api/me', { notice: NOTICE_VERSION }); }
    catch (e) { setMsg({ text: (e as Error).message, ok: false }); return; }
    localStorage.setItem(ASKED_KEY, '1');
    setGate(null);
    startSensors();
  }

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
    f.oncancel = () => fail(new Error('No photo taken. A selfie is required. If your camera did not open, allow camera access for your browser in your phone settings, then try again.'));
    // stays on screen if the browser silently refuses to open a camera (some in-app browsers send no event at all)
    setMsg({ text: 'Opening your camera… If nothing opens, allow camera access or open this page in Chrome or Safari.', ok: true });
    f.click();
  });

  async function punch(checkpoint?: { place: string; note: string }) {
    if (!geo) { setAskAgain(true); if (checkpoint) setMsg({ text: geoErr || 'Getting your location…', ok: false }); return; } // location refused: ask again
    setMsg(null);
    try {
      const v = video.current;
      const photo = camOk && v?.videoWidth ? toJpeg(v, v.videoWidth, v.videoHeight, user.name) : await fromPicker();
      setMsg(null);
      // asked after the photo: a dialog before it uses up the tap, and the browser then won't open the camera
      if (geo.accuracy > WEAK_GPS_M && !confirm(`Your location is only accurate to about ${fmtDist(geo.accuracy)}, so HR may see this ${checkpoint ? 'checkpoint' : 'check-in'} in the wrong place.\n\nFor a better fix, use your phone outdoors or near a window. Check in anyway?`)) return;
      setBusy(true); // not before the photo, or an unopened camera would leave the button stuck
      setShot(photo);
      const r = await post<P & { checkinId: string; site: SiteMatch | null }>('/api/punch', { lat: geo.latitude, lng: geo.longitude, acc: geo.accuracy, photo, device: deviceId(), gpsAge: Date.now() - geo.at, checkpoint });
      setCp(null);
      setDone({ ...r, photo }); // full-screen confirmation covers the button, so a second tap can't undo this one
      navigator.vibrate?.([60, 40, 60]);
      await load();
    } catch (e) { setMsg({ text: (e as Error).message, ok: false }); }
    setBusy(false);
    setShot('');
  }

  const reask = (denied.cam && canReask('cam')) || (denied.geo && canReask('geo'));
  const last = today.filter(p => p.type !== 'checkpoint').at(-1); // checkpoints don't change checked-in / out
  const next = last?.type === 'in' ? 'out' : 'in';

  return (
    <Shell who={user.name} sub={user.department || user.emp_no} tabs={EMP_TABS} active="att" onTab={goTab}>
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
            {camOk === false && !shot && <div className="hint"><div><b>Camera preview unavailable</b><br />{camErr}<br />
              <button type="button" className="btn ghost sm" onClick={startCamera}>Try camera again</button><br />
              Or tap {next === 'in' ? 'Check In' : 'Check Out'} to take a photo with your phone&apos;s camera.</div></div>}
          </div>
          <input ref={file} type="file" accept="image/*" capture="user" hidden />

          <div className="loc">
            <span className={`dot ${geoErr ? 'bad' : !geo || geo.accuracy > WEAK_GPS_M ? '' : 'ok'}`} />
            <span>{geoErr || (!geo ? 'Getting your location…' : geo.accuracy > WEAK_GPS_M
              ? `Location is approximate (±${fmtDist(geo.accuracy)}). Use your phone or move near a window for GPS.`
              : `Location ready (±${Math.round(geo.accuracy)} m)`)}</span>
          </div>
          {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</div>}
          <button className={`btn block punch ${next === 'out' ? 'alt' : ''}`} disabled={(!geo && !denied.geo) || busy || !!gate} onClick={() => punch()}>
            {busy && !cp ? 'Saving…' : next === 'in' ? 'Check In' : 'Check Out'}
          </button>
          {user.field && (next === 'out'
            ? <button className="btn block ghost checkpoint" disabled={!geo || busy || !!gate} onClick={() => setCp({ place: '', note: '' })}>📍 Checkpoint</button>
            : <p className="muted small" style={{ textAlign: 'center', margin: '8px 0 0' }}>Check in to start logging checkpoints at shops and customers.</p>)}
          <p className="muted small" style={{ textAlign: 'center', margin: '8px 0 0' }}>
            A selfie and your GPS location are recorded with each check-in and check-out. <a href="/privacy" target="_blank">Privacy notice</a>
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Today</h3>
          <ul className="log">
            {today.length ? today.map(p => (
              <li key={p.id}><span className={`pill ${p.type}`}>{LABEL[p.type]}</span>
                <span className="muted small">{p.place && <>{p.place}<br /></>}<span className="mono">{checkinId(p.id)}</span></span><b>{fmtTime(p.ts)}</b></li>
            )) : <li className="muted" style={{ display: 'block' }}>No records yet</li>}
          </ul>
        </div>
      </main>
      {cp && !done && (
        <div className="success" role="dialog" aria-modal="true" aria-labelledby="cp-title">
          <form className="success-card notice" onSubmit={e => { e.preventDefault(); punch({ place: cp.place.trim(), note: cp.note.trim() }); }}>
            <h2 id="cp-title">📍 Checkpoint</h2>
            <p className="muted small">Your selfie and location are saved with the place name.</p>
            <div className="field"><label htmlFor="cp-place">Shop or customer</label>
              <input id="cp-place" required maxLength={80} autoFocus value={cp.place} onChange={e => setCp({ ...cp, place: e.target.value })} placeholder="e.g. Senheng Bukit Tinggi" /></div>
            <div className="field"><label htmlFor="cp-note">Note <span className="muted">(optional)</span></label>
              <textarea id="cp-note" rows={2} maxLength={300} value={cp.note} onChange={e => setCp({ ...cp, note: e.target.value })} placeholder="e.g. Delivered brochures, met the manager" /></div>
            {msg && <div className={`msg show ${msg.ok ? 'ok' : 'err'}`} role="alert">{msg.text}</div>}
            <button className="btn block punch" disabled={busy || !cp.place.trim()}>{busy ? 'Saving…' : 'Take selfie & log'}</button>
            <button type="button" className="linkbtn" style={{ display: 'block', margin: '10px auto 0' }} onClick={() => { setCp(null); setMsg(null); }}>Cancel</button>
          </form>
        </div>
      )}
      {gate && (
        <div className="success" role="dialog" aria-modal="true" aria-labelledby="gate-title">
          <div className="success-card notice">
            <h2 id="gate-title">Before you check in<span className="muted small" lang="ms">Sebelum anda daftar masuk</span></h2>
            <p className="small">This portal needs your <b>camera</b> and <b>location</b>.
              <span className="muted" lang="ms"> Portal ini memerlukan kamera dan lokasi anda.</span></p>
            <ul>
              <li><b>📷 Selfie</b> at each check-in and check-out, to confirm it's you.
                <span className="muted" lang="ms"> Swafoto setiap kali daftar masuk dan keluar.</span></li>
              <li><b>📍 Location</b> only at those moments, to confirm you're at work. Never tracked in the background.
                <span className="muted" lang="ms"> Lokasi pada waktu itu sahaja. Tidak dijejak di latar belakang.</span></li>
              <li><b>📱 Device info</b> (browser, IP address, phone ID), to spot mistakes.
                <span className="muted" lang="ms"> Maklumat peranti, untuk mengesan kesilapan.</span></li>
              <li><b>📝 Leave</b> applications, and any MC or document photo you attach, for HR to approve.
                <span className="muted" lang="ms"> Permohonan cuti dan foto MC atau dokumen yang anda lampirkan.</span></li>
              <li>Only HR can see them. Selfies are deleted automatically after a set time.
                <span className="muted" lang="ms"> Hanya HR boleh melihatnya. Swafoto dipadam secara automatik.</span></li>
            </ul>
            <p className="small">Next, your phone will ask to allow camera and location. Tap <b>Allow</b>.
              <span className="muted" lang="ms"> Seterusnya, telefon anda akan meminta kebenaran. Tekan Benarkan.</span></p>
            <p className="small"><a href="/privacy" target="_blank">Read the full privacy notice · Baca notis privasi penuh</a></p>
            {msg && <div className="msg show err" role="alert">{msg.text}</div>}
            <button className="btn block punch" disabled={wait > 0} onClick={allow} aria-describedby="gate-title">
              {wait > 0 ? `Please read (${wait}) · Sila baca` : `${gate === 'notice' ? 'I understand, r' : 'R'}equest permissions · Minta kebenaran`}
            </button>
            <p className="muted small" style={{ margin: '8px 0 0' }}>Don&apos;t want to? Talk to HR about another way to record attendance.
              <span lang="ms"> Tidak mahu? Berbincang dengan HR.</span></p>
            <p className="small" style={{ margin: '6px 0 0' }}><button type="button" className="linkbtn" onClick={signOut}>Sign out · Log keluar</button></p>
          </div>
        </div>
      )}
      {!gate && !done && !cp && askAgain && (denied.cam || denied.geo) && (
        <div className="success" role="dialog" aria-modal="true" aria-labelledby="ask-title">
          <div className="success-card notice">
            <h2 id="ask-title">Please allow {denied.cam && denied.geo ? 'camera and location' : denied.cam ? 'camera' : 'location'}
              <span className="muted small" lang="ms">Sila benarkan {denied.cam && denied.geo ? 'kamera dan lokasi' : denied.cam ? 'kamera' : 'lokasi'}</span></h2>
            <p className="small">You need {denied.cam && denied.geo ? 'both' : 'this'} to check in. Tap {denied.cam && denied.geo && reask ? 'each button' : 'the button'}, then tap <b>Allow</b>.
              <span className="muted" lang="ms"> Tekan butang di bawah, kemudian tekan Benarkan.</span></p>
            {denied.cam && canReask('cam') && <ReaskButton k="cam" />}
            {denied.geo && canReask('geo') && <ReaskButton k="geo" />}
            <p className="small"><b>No popup?</b> Your browser has blocked it:
              <span className="muted" lang="ms"> Tiada pertanyaan? Pelayar anda telah menyekatnya:</span></p>
            <ol className="small">
              <li>Tap the icon to the left of the web address, then <b>Permissions</b>.
                <span className="muted" lang="ms"> Tekan ikon di kiri alamat web, kemudian Kebenaran.</span></li>
              <li>Turn on <b>{denied.cam && denied.geo ? 'Camera and Location' : denied.cam ? 'Camera' : 'Location'}</b>. If it is missing, tap <b>Reset permissions</b>.
                <span className="muted" lang="ms"> Hidupkan, atau tetapkan semula kebenaran.</span></li>
              <li>Come back here and tap the button below.
                <span className="muted" lang="ms"> Kembali ke sini dan tekan butang di bawah.</span></li>
            </ol>
            {/* reload, not a retry in place: Safari and Firefox only ask again on a fresh page */}
            <button className={`btn block ${reask ? 'ghost' : 'punch'}`} onClick={() => location.reload()}>{reask ? 'Reload page · Muat semula' : 'Ask again · Minta sekali lagi'}</button>
            <button type="button" className="linkbtn" style={{ display: 'block', margin: '10px auto 0' }} onClick={() => setAskAgain(false)}>Not now · Bukan sekarang</button>
          </div>
        </div>
      )}
      {done && (
        <div className="success" role="dialog" aria-modal="true" aria-labelledby="done-title">
          <div className="success-card">
            <div className={`tick ${done.type}`} aria-hidden="true">✓</div>
            <h2 id="done-title">{done.type === 'in' ? 'Checked in' : done.type === 'out' ? 'Checked out' : 'Checkpoint logged'}</h2>
            {done.place && <p style={{ margin: '2px 0' }}><b>{done.place}</b></p>}
            <div className="clock">{fmtTime(done.ts)}</div>
            <p className="muted small">{new Date(done.ts).toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <img src={done.photo} alt="Your check-in selfie" />
            <p className="small">Check-in ID <b className="mono">{done.checkinId}</b><br /><span className="muted">Quote this to HR if there is a problem with this record</span></p>
            {done.site && (done.site.inside
              ? <p><span className="pill in">At {done.site.name}</span></p>
              : <p><span className="pill warn">{fmtDist(done.site.distance)} from {done.site.name}</span><br />
                  <span className="small muted">You're outside the work area, so HR will see this as off-site.</span></p>)}
            <p>{done.type === 'in' ? 'Have a great day!' : done.type === 'out' ? 'Thanks, see you next time!' : 'On to the next one!'}</p>
            <button className="btn block punch" autoFocus onClick={() => setDone(null)}>Done</button>
          </div>
        </div>
      )}
    </Shell>
  );
}
