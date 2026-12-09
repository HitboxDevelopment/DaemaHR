import { db, dayOf, timeOf, getWorkRules } from '@/lib/db';
import { apiUser } from '@/lib/auth';
import { NOTICE_VERSION } from '@/lib/hr';

export type Alert = { key: string; level: 'action' | 'warn' | 'info'; title: string; detail: string; href: string };
const names = (r: { name: string }[], n = 3) => r.slice(0, n).map(x => x.name).join(', ') + (r.length > n ? ` and ${r.length - n} more` : '');
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** What needs HR's attention, most urgent first: approvals, missing check-outs, late arrivals, notices, holidays. */
export async function GET() {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sql = await db();
  const today = dayOf(Date.now()), weekAgo = dayOf(Date.now() - 7 * 864e5), soon = dayOf(Date.now() + 7 * 864e5);
  const rules = await getWorkRules();
  const [leave, open, firstIns, notice] = [
    await sql<{ name: string; type: string; start_day: string }[]>`SELECT u.name, l.type, l.start_day FROM hr.leaves l JOIN hr.users u ON u.id = l.user_id
      WHERE l.status = 'pending' ORDER BY l.start_day`,
    // last punch of a past day was a check-in: nobody checked out
    await sql<{ user_id: number; name: string; day: string; type: string }[]>`SELECT DISTINCT ON (p.user_id, p.day) p.user_id, u.name, p.day, p.type
      FROM hr.punches p JOIN hr.users u ON u.id = p.user_id WHERE p.day >= ${weekAgo} AND p.day < ${today} AND p.type <> 'checkpoint'
      ORDER BY p.user_id, p.day, p.ts DESC`.then(r => r.filter(x => x.type === 'in')),
    await sql<{ name: string; ts: number }[]>`SELECT DISTINCT ON (p.user_id) u.name, p.ts FROM hr.punches p JOIN hr.users u ON u.id = p.user_id
      WHERE p.day = ${today} AND p.type = 'in' ORDER BY p.user_id, p.ts`,
    await sql<{ name: string }[]>`SELECT name FROM hr.users WHERE role = 'employee' AND active AND notice_version IS DISTINCT FROM ${NOTICE_VERSION} ORDER BY name`,
  ];
  const workToday = rules.workDays.includes(new Date(today + 'T00:00Z').getUTCDay()) && !rules.holidays.some(h => h.date === today);
  const late = workToday ? firstIns.filter(f => timeOf(f.ts).slice(0, 5) > rules.start) : [];
  const soonStarting = leave.filter(l => l.start_day <= soon);

  const out: Alert[] = [];
  if (leave.length) out.push({ key: 'leave', level: 'action', title: `${plural(leave.length, 'leave application')} to approve`,
    detail: names(leave) + (soonStarting.length ? ` · ${soonStarting.length} start${soonStarting.length === 1 ? 's' : ''} within a week` : ''), href: '/admin?tab=leave' });
  if (open.length) out.push({ key: 'open', level: 'warn', title: `${plural(open.length, 'missing check-out')} this week`,
    detail: open.slice(0, 3).map(o => `${o.name} (${o.day.slice(8)}/${o.day.slice(5, 7)})`).join(', ') + (open.length > 3 ? ` and ${open.length - 3} more` : '') + '. Their hours are incomplete.',
    href: open.length === 1 ? `/admin/employee/${open[0].user_id}?from=${open[0].day}&to=${open[0].day}` : '/admin/transactions' });
  if (late.length) out.push({ key: 'late', level: 'warn', title: `${plural(late.length, 'late arrival')} today`,
    detail: `${names(late)} · after ${rules.start}`, href: '/admin/transactions' });
  if (notice.length) out.push({ key: 'notice', level: 'info', title: `${plural(notice.length, 'employee')} yet to accept the privacy notice`,
    detail: `${names(notice)}. They are asked on their next visit and can't check in or apply for leave until they do.`, href: '/admin?tab=emps' });
  for (const h of rules.holidays.filter(h => h.date >= today && h.date <= soon)) out.push({ key: 'hol' + h.date, level: 'info',
    title: `${h.name} on ${new Date(h.date + 'T00:00').toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'short' })}`,
    detail: 'Public holiday: nobody is marked absent.', href: '/admin?tab=set#work' });
  return Response.json(out, { headers: { 'Cache-Control': 'no-store' } });
}
