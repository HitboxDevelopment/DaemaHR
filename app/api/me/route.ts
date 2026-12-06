import { db, currentShift } from '@/lib/db';
import { apiUser } from '@/lib/auth';

export async function GET() {
  const me = await apiUser();
  if (me instanceof Response) return me;
  const { day } = await currentShift(me.id); // after midnight an open shift still shows yesterday's check-in
  const sql = await db();
  const today = await sql`SELECT type, ts FROM hr.punches WHERE user_id = ${me.id} AND day = ${day} ORDER BY ts`;
  return Response.json({ user: me, today });
}
