import { db, timeOf } from '@/lib/db';
import { apiUser } from '@/lib/auth';
import { checkinId, parseCheckinId, leaveId, parseLeaveId, PUNCH_LABEL, type PunchType } from '@/lib/hr';

export type Hit = { kind: 'employee' | 'checkin' | 'month' | 'leave'; title: string; sub: string; href: string };

/**
 * One box for everything: employee name, ID or department; a check-in ID (CHK-000123 or 123); a date (2026-11-03:
 * that day's check-ins); a month (2026-11: the transactions report); an IP address or device id (check-ins from it).
 */
export async function GET(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 100);
  if (q.length < 2) return Response.json([]);
  const sql = await db();
  const like = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : null;
  const lv = parseLeaveId(q);
  const id = lv == null ? parseCheckinId(q) : null;

  const [emps, punches, leaves] = await Promise.all([
    sql`SELECT id, emp_no, name, department, active FROM hr.users
        WHERE role = 'employee' AND (name ILIKE ${like} OR emp_no ILIKE ${like} OR department ILIKE ${like})
        ORDER BY active DESC, name LIMIT 10`,
    sql`SELECT p.id, p.user_id, p.type, p.ts, p.day, p.place, u.name, u.emp_no FROM hr.punches p JOIN hr.users u ON u.id = p.user_id
        WHERE ${id != null ? sql`p.id = ${id} OR` : sql``} ${date ? sql`p.day = ${date} OR` : sql``} p.ip = ${q} OR p.device = ${q} OR p.place ILIKE ${like}
        ORDER BY p.ts DESC LIMIT 30`,
    lv != null ? sql`SELECT l.id, l.type, l.start_day, l.end_day, l.status, u.name, u.emp_no FROM hr.leaves l JOIN hr.users u ON u.id = l.user_id WHERE l.id = ${lv}` : [],
  ]);
  const hits: Hit[] = [];
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(q)) hits.push({ kind: 'month', title: `Attendance Transactions for ${q}`, sub: 'Monthly report', href: `/admin/transactions?month=${q}` });
  for (const l of leaves) hits.push({
    kind: 'leave', title: `${leaveId(l.id)} · ${l.type} · ${l.name}`, sub: `${l.emp_no} · ${l.start_day}${l.end_day !== l.start_day ? ' to ' + l.end_day : ''} · ${l.status}`,
    href: `/admin?tab=leave&status=all#lv${l.id}`,
  });
  for (const p of punches) hits.push({
    kind: 'checkin', title: `${checkinId(p.id)} · ${PUNCH_LABEL[p.type as PunchType]}${p.place ? ` at ${p.place}` : ''} · ${p.name}`,
    sub: `${p.emp_no} · ${p.day} ${timeOf(p.ts)}`, href: `/admin/employee/${p.user_id}?from=${p.day}&to=${p.day}#p${p.id}`,
  });
  for (const e of emps) hits.push({
    kind: 'employee', title: e.name, sub: [e.emp_no, e.department, !e.active && 'Inactive'].filter(Boolean).join(' · '), href: `/admin/employee/${e.id}`,
  });
  return Response.json(hits, { headers: { 'Cache-Control': 'no-store' } });
}
