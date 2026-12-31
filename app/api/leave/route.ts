import { db, dayOf, getWorkRules } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';
import { NOTICE_VERSION } from '@/lib/hr';
import { applyLeave, balances, type LeaveRow } from '@/lib/leave';

/** The signed-in employee's leave: balances, their applications, and what's needed to count days in the form. */
export async function GET() {
  const me = await apiUser('employee');
  if (me instanceof Response) return me;
  const sql = await db();
  const today = dayOf(Date.now()), y = +today.slice(0, 4);
  // each year has its own entitlement; an application can start from 30 days back to 400 days ahead
  const years = Object.fromEntries(await Promise.all([y - 1, y, y + 1, y + 2].map(async n => [n, await balances(me.id, String(n))])));
  const [leaves, rules] = [
    await sql<LeaveRow[]>`SELECT id, type, start_day, end_day, half, days::float8 days, reason, attachment IS NOT NULL attachment, status, created, decided_at, note
                          FROM hr.leaves WHERE user_id = ${me.id} ORDER BY start_day DESC, id DESC LIMIT 100`,
    await getWorkRules()];
  return Response.json({ balances: years[y], years, leaves, rules, today }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Apply ({type, from, to, half?, reason?, attachment?}) or cancel ({cancel: id}). */
export async function POST(req: Request) {
  const me = await apiUser('employee');
  if (me instanceof Response) return me;
  const body = await req.json().catch(() => ({}));
  const sql = await db();
  if (body?.cancel != null) {
    // pending, or approved but not started yet; HR sees it as cancelled
    const r = await sql`UPDATE hr.leaves SET status = 'cancelled', decided_at = ${Date.now()}
                        WHERE id = ${Number(body.cancel) || 0} AND user_id = ${me.id}
                          AND (status = 'pending' OR (status = 'approved' AND start_day > ${dayOf(Date.now())})) RETURNING id`;
    return r.length ? Response.json({ ok: true }) : bad('This leave can no longer be cancelled. Ask HR.', 409);
  }
  const [{ notice_version, must_change_pw }] = await sql`SELECT notice_version, must_change_pw FROM hr.users WHERE id = ${me.id}`;
  if (must_change_pw) return bad('Set your own password first (Account tab)', 403);
  if (notice_version !== NOTICE_VERSION) return bad('Please read and accept the privacy notice on the Attendance tab first', 403);
  const r = await applyLeave(me.id, body);
  return Array.isArray(r) ? bad(...r) : Response.json(r);
}
