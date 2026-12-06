import { db, dayOf, type Punch } from '@/lib/db';
import { apiUser } from '@/lib/auth';
import { summarize } from '@/lib/hr';
import { signedPhotoUrls } from '@/lib/storage';

export async function GET(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const q = new URL(req.url).searchParams.get('day');
  const day = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : dayOf(Date.now());
  const sql = await db();
  const [[{ total }], punches, trend] = await Promise.all([
    sql`SELECT COUNT(*) total FROM hr.users WHERE role = 'employee' AND active`,
    sql<Punch[]>`SELECT p.*, u.emp_no, u.name, u.department FROM hr.punches p JOIN hr.users u ON u.id = p.user_id
                 WHERE p.day = ${day} ORDER BY p.ts`,
    sql`SELECT day, COUNT(DISTINCT user_id) n FROM hr.punches WHERE type = 'in' AND day >= ${dayOf(Date.now() - 13 * 864e5)}
        GROUP BY day ORDER BY day`,
  ]);
  const summary = summarize(punches);
  const recent = punches.slice(-50).reverse();
  const urls = await signedPhotoUrls(recent.flatMap(p => p.photo ?? [])); // one Storage call instead of one per thumbnail
  let i = 0;
  return Response.json({
    day, total, present: summary.length, onDuty: summary.filter(s => s.open != null).length,
    hours: +summary.reduce((a, s) => a + s.hours, 0).toFixed(2),
    summary, recent: recent.map(p => ({ ...p, photo_url: p.photo ? urls[i++] : null })), trend,
  });
}
