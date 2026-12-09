import { balances } from '@/lib/leave';
import { db, dayOf, timeOf, getSites, type Punch } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';
import { summarize } from '@/lib/hr';
import { annotate, withPhotoUrls } from '@/lib/audit';

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** One employee's attendance for a date range: summary, per-day hours and every punch with photo, site and flags. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) return bad('Not found', 404);
  const sp = new URL(req.url).searchParams, today = dayOf(Date.now());
  const from = isDay(sp.get('from')) ? sp.get('from')! : today.slice(0, 8) + '01';
  const to = isDay(sp.get('to')) ? sp.get('to')! : today;
  if (from > to) return bad('"From" must be before "to"');
  if (Date.parse(to) - Date.parse(from) > 366 * 864e5) return bad('Pick a range of one year or less');

  const sql = await db();
  const [employee] = await sql`SELECT id, emp_no, name, department, active, notice_version, notice_at FROM hr.users WHERE id = ${id} AND role = 'employee'`;
  if (!employee) return bad('Not found', 404);
  const punches = await sql<Punch[]>`SELECT p.*, u.emp_no, u.name, u.department FROM hr.punches p JOIN hr.users u ON u.id = p.user_id
                                     WHERE p.user_id = ${id} AND p.day BETWEEN ${from} AND ${to} ORDER BY p.ts`;
  const audited = await withPhotoUrls(await annotate(punches));
  const days = summarize(punches);
  const hours = days.reduce((a, d) => a + d.hours, 0);
  // average first check-in as clock time (Malaysia), e.g. "08:47"
  const firstIns = days.flatMap(d => d.first_in ? [timeOf(d.first_in).split(':').slice(0, 2).map(Number)] : []).map(([h, m]) => h * 60 + m);
  const avgIn = firstIns.length ? Math.round(firstIns.reduce((a, b) => a + b, 0) / firstIns.length) : null;

  return Response.json({
    leaves: await sql`SELECT id, type, start_day, end_day, half, days::float8 days, status, note FROM hr.leaves
                      WHERE user_id = ${id} AND start_day <= ${to} AND end_day >= ${from} AND status IN ('pending','approved') ORDER BY start_day`,
    balances: await balances(id),
    employee, from, to, sites: await getSites(), // so each check-in map can draw the geofences
    summary: {
      daysPresent: days.length, hours: +hours.toFixed(2), avgHours: days.length ? +(hours / days.length).toFixed(2) : 0,
      avgFirstIn: avgIn == null ? null : `${String(Math.floor(avgIn / 60)).padStart(2, '0')}:${String(avgIn % 60).padStart(2, '0')}`,
      missingCheckouts: days.filter(d => d.open != null).length,
      flagged: audited.filter(p => p.flags.length).length,
      offsite: audited.filter(p => p.site && !p.site.inside).length,
    },
    days: days.reverse(),
    punches: audited.reverse(),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
