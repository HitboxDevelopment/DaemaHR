import { db, currentShift } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';
import { NOTICE_VERSION } from '@/lib/hr';

export async function GET() {
  const me = await apiUser();
  if (me instanceof Response) return me;
  const { day } = await currentShift(me.id); // after midnight an open shift still shows yesterday's check-in
  const sql = await db();
  const [today, [{ notice_version }]] = await Promise.all([
    sql`SELECT id, type, ts, place FROM hr.punches WHERE user_id = ${me.id} AND day = ${day} ORDER BY ts`,
    sql`SELECT notice_version FROM hr.users WHERE id = ${me.id}`,
  ]);
  return Response.json({ user: me, today, noticeAcked: notice_version === NOTICE_VERSION });
}

/** Employee acknowledges the current privacy notice; kept as evidence they were informed. */
export async function POST(req: Request) {
  const me = await apiUser('employee');
  if (me instanceof Response) return me;
  const { notice } = await req.json().catch(() => ({}));
  if (notice !== NOTICE_VERSION) return bad('Please reload the page to see the current privacy notice', 409);
  const sql = await db();
  await sql`UPDATE hr.users SET notice_version = ${NOTICE_VERSION}, notice_at = ${Date.now()} WHERE id = ${me.id}`;
  return Response.json({ ok: true });
}
