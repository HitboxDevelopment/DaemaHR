import 'server-only';
import { db, dayOf, TZ, getWorkRules } from './db';
import { attendanceTransactions, type LeaveSpan, type PunchLike, type TxEmployee } from './hr';

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Range from ?month=YYYY-MM or ?from=&to= (default: this month). Returns an error message or the range. */
export function txRange(sp: URLSearchParams): { from: string; to: string } | string {
  const month = sp.get('month');
  if (month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return 'Month must look like 2026-11';
    const [y, m] = month.split('-').map(Number);
    return { from: `${month}-01`, to: `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` };
  }
  const today = dayOf(Date.now()), from = sp.get('from'), to = sp.get('to');
  const r = { from: isDay(from) ? from : today.slice(0, 8) + '01', to: isDay(to) ? to : today };
  if (r.from > r.to) return '"From" must be before "to"';
  if (Date.parse(r.to) - Date.parse(r.from) > 366 * 864e5) return 'Pick a range of one year or less';
  return r;
}

/** Employees (all, one, or one department) with their attendance transactions for the range. */
export async function loadTransactions(from: string, to: string, emp: number | null, dept: string | null) {
  const sql = await db();
  const where = sql`u.role = 'employee' ${emp ? sql`AND u.id = ${emp}` : sql``} ${dept ? sql`AND u.department = ${dept}` : sql``}`;
  // inactive staff only appear if they worked in the range
  const emps = await sql<TxEmployee[]>`
    SELECT u.id, u.emp_no, u.name, u.department, u.created FROM hr.users u
    WHERE ${where} AND (u.active OR EXISTS (SELECT 1 FROM hr.punches p WHERE p.user_id = u.id AND p.day BETWEEN ${from} AND ${to}))
    ORDER BY u.name, u.emp_no`;
  const punches = emps.length ? await sql<PunchLike[]>`
    SELECT user_id, day, type, ts FROM hr.punches WHERE day BETWEEN ${from} AND ${to} AND user_id = ANY(${emps.map(e => e.id)}) ORDER BY ts` : [];
  const leaves = emps.length ? await sql<LeaveSpan[]>`
    SELECT user_id, type, start_day, end_day, half FROM hr.leaves
    WHERE status = 'approved' AND start_day <= ${to} AND end_day >= ${from} AND user_id = ANY(${emps.map(e => e.id)})` : [];
  const rules = await getWorkRules();
  return { rules, groups: attendanceTransactions(emps, punches, from, to, dayOf(Date.now()), rules, TZ, leaves) };
}
