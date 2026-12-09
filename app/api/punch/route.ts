import { db, currentShift, getSites } from '@/lib/db';
import { matchSite, NOTICE_VERSION, checkinId } from '@/lib/hr';
import { uploadPhoto, deletePhotos } from '@/lib/storage';
import { apiUser, bad } from '@/lib/auth';

export async function POST(req: Request) {
  const me = await apiUser('employee');
  if (me instanceof Response) return me;
  if (+(req.headers.get('content-length') ?? 0) > 4e6) return bad('Photo too large', 413); // Vercel caps bodies at 4.5 MB
  const { lat, lng, acc, photo, device, gpsAge } = await req.json().catch(() => ({}));
  if (![lat, lng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return bad('GPS location is required');
  const b64 = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof photo === 'string' ? photo : '')?.[1];
  if (!b64) return bad('A selfie photo is required');
  const img = Buffer.from(b64, 'base64');
  if (img[0] !== 0xff || img[1] !== 0xd8) return bad('Invalid photo');

  const sql = await db();
  const [{ notice_version }] = await sql`SELECT notice_version FROM hr.users WHERE id = ${me.id}`;
  if (notice_version !== NOTICE_VERSION) return bad('Please read and accept the privacy notice first (reload the page)', 403); // PDPA s.7: notice before collection

  const ts = Date.now();
  const { open, day, last } = await currentShift(me.id, ts);
  // Double-tap guard: with one toggle button, a second tap would instantly undo the first (check in → check out).
  if (last && ts - last.ts < 60e3) {
    return bad(`You already ${last.type === 'in' ? 'checked in' : 'checked out'} ${Math.round((ts - last.ts) / 1000)} seconds ago. Wait a minute if you really meant to ${last.type === 'in' ? 'check out' : 'check in again'}.`, 409);
  }
  const type = open ? 'out' : 'in'; // one button toggles check-in / check-out
  const file = `${day}_${me.id}_${ts}.jpg`;
  await uploadPhoto(file, img);
  let id: number;
  try {
    // audit details: all phone-reported, so used only to flag, never trusted for access
    const ua = req.headers.get('user-agent')?.slice(0, 300) ?? null;
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || null;
    const dev = typeof device === 'string' && /^[\w-]{8,64}$/.test(device) ? device : null;
    const age = Number.isFinite(gpsAge) ? Math.min(Math.max(Math.round(gpsAge / 1000), 0), 86400) : null;
    [{ id }] = await sql`INSERT INTO hr.punches (user_id, type, ts, day, lat, lng, acc, photo, ua, ip, device, gps_age)
              VALUES (${me.id}, ${type}, ${ts}, ${day}, ${lat}, ${lng}, ${Number.isFinite(acc) ? acc : null}, ${file}, ${ua}, ${ip}, ${dev}, ${age}) RETURNING id`;
  } catch (e) {
    await deletePhotos([file]).catch(() => {}); // no row will point at it, so cleanup could never find it
    throw e;
  }
  return Response.json({ id, checkinId: checkinId(id), type, ts, site: matchSite(lat, lng, await getSites()) });
}
