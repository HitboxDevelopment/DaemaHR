import { db, currentShift, getSites } from '@/lib/db';
import { matchSite, NOTICE_VERSION, checkinId } from '@/lib/hr';
import { uploadPhoto, deletePhotos } from '@/lib/storage';
import { apiUser, bad } from '@/lib/auth';

export async function POST(req: Request) {
  const me = await apiUser('employee');
  if (me instanceof Response) return me;
  if (+(req.headers.get('content-length') ?? 0) > 4e6) return bad('Photo too large', 413); // Vercel caps bodies at 4.5 MB
  const { lat, lng, acc, photo, device, gpsAge, checkpoint } = await req.json().catch(() => ({}));
  if (![lat, lng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return bad('GPS location is required');
  const b64 = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof photo === 'string' ? photo : '')?.[1];
  if (!b64) return bad('A selfie photo is required');
  const img = Buffer.from(b64, 'base64');
  if (img[0] !== 0xff || img[1] !== 0xd8) return bad('Invalid photo');

  const sql = await db();
  const [{ notice_version, field, must_change_pw }] = await sql`SELECT notice_version, field, must_change_pw FROM hr.users WHERE id = ${me.id}`;
  if (must_change_pw) return bad('Set your own password first (Account tab)', 403);
  if (notice_version !== NOTICE_VERSION) return bad('Please read and accept the privacy notice first (reload the page)', 403); // PDPA s.7: notice before collection

  // Checkpoint: field staff log a shop or customer stop during their shift; it doesn't touch check-in/out
  const place = checkpoint != null ? String(checkpoint?.place ?? '').trim().slice(0, 80) : null;
  const note = checkpoint != null ? String(checkpoint?.note ?? '').trim().slice(0, 300) || null : null;
  if (checkpoint != null && !field) return bad('Checkpoints are for field staff. Ask HR to set you up as field staff.', 403);
  if (checkpoint != null && !place) return bad('Enter the shop or customer name');

  const ts = Date.now();
  const { open, day, last } = await currentShift(me.id, ts);
  if (place != null) {
    if (!open) return bad('Check in first, then log checkpoints during your shift', 409);
    const [prevCp] = await sql`SELECT ts FROM hr.punches WHERE user_id = ${me.id} AND type = 'checkpoint' ORDER BY ts DESC LIMIT 1`;
    if (prevCp && ts - prevCp.ts < 60e3) return bad(`You logged a checkpoint ${Math.round((ts - prevCp.ts) / 1000)} seconds ago. Wait a minute before the next one.`, 409);
  }
  // Double-tap guard: with one toggle button, a second tap would instantly undo the first (check in → check out).
  else if (last && ts - last.ts < 60e3) {
    return bad(`You already ${last.type === 'in' ? 'checked in' : 'checked out'} ${Math.round((ts - last.ts) / 1000)} seconds ago. Wait a minute if you really meant to ${last.type === 'in' ? 'check out' : 'check in again'}.`, 409);
  }
  const type = place != null ? 'checkpoint' : open ? 'out' : 'in'; // the main button toggles check-in / check-out
  const file = `${day}_${me.id}_${ts}.jpg`;
  await uploadPhoto(file, img);
  let id: number;
  try {
    // audit details: all phone-reported, so used only to flag, never trusted for access
    const ua = req.headers.get('user-agent')?.slice(0, 300) ?? null;
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || null;
    const dev = typeof device === 'string' && /^[\w-]{8,64}$/.test(device) ? device : null;
    const age = Number.isFinite(gpsAge) ? Math.min(Math.max(Math.round(gpsAge / 1000), 0), 86400) : null;
    [{ id }] = await sql`INSERT INTO hr.punches (user_id, type, ts, day, lat, lng, acc, photo, ua, ip, device, gps_age, place, note)
              VALUES (${me.id}, ${type}, ${ts}, ${day}, ${lat}, ${lng}, ${Number.isFinite(acc) ? acc : null}, ${file}, ${ua}, ${ip}, ${dev}, ${age}, ${place}, ${note}) RETURNING id`;
  } catch (e) {
    await deletePhotos([file]).catch(() => {}); // no row will point at it, so cleanup could never find it
    throw e;
  }
  // field staff aren't expected at a work site, so no "x km from the office" warning for them
  return Response.json({ id, checkinId: checkinId(id), type, ts, place, site: field ? null : matchSite(lat, lng, await getSites()) });
}
