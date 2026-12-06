import { db, currentShift } from '@/lib/db';
import { uploadPhoto, deletePhotos } from '@/lib/storage';
import { apiUser, bad } from '@/lib/auth';

export async function POST(req: Request) {
  const me = await apiUser('employee');
  if (me instanceof Response) return me;
  if (+(req.headers.get('content-length') ?? 0) > 4e6) return bad('Photo too large', 413); // Vercel caps bodies at 4.5 MB
  const { lat, lng, acc, photo } = await req.json().catch(() => ({}));
  if (![lat, lng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return bad('GPS location is required');
  const b64 = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof photo === 'string' ? photo : '')?.[1];
  if (!b64) return bad('A selfie photo is required');
  const img = Buffer.from(b64, 'base64');
  if (img[0] !== 0xff || img[1] !== 0xd8) return bad('Invalid photo');

  const ts = Date.now();
  const { open, day } = await currentShift(me.id, ts);
  const type = open ? 'out' : 'in'; // one button toggles check-in / check-out
  const file = `${day}_${me.id}_${ts}.jpg`;
  const sql = await db();
  await uploadPhoto(file, img);
  try {
    await sql`INSERT INTO hr.punches (user_id, type, ts, day, lat, lng, acc, photo)
              VALUES (${me.id}, ${type}, ${ts}, ${day}, ${lat}, ${lng}, ${Number.isFinite(acc) ? acc : null}, ${file})`;
  } catch (e) {
    await deletePhotos([file]).catch(() => {}); // no row will point at it, so cleanup could never find it
    throw e;
  }
  return Response.json({ type, ts });
}
