import 'server-only';
import { db, dayOf, getLeaveTypes, getWorkRules } from './db';
import { leaveDays, LEAVE_BACKDATE_DAYS, MAX_LEAVE_SPAN, type LeaveType } from './hr';
import { uploadPhoto, deletePhotos } from './storage';

export type LeaveRow = {
  id: number; user_id: number; type: string; start_day: string; end_day: string; half: 'am' | 'pm' | null; days: number;
  reason: string; attachment: string | null; status: string; created: number; decided_at: number | null; note: string | null;
};
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

/** Leave types with this employee's own yearly days where HR set them (`default` keeps the company figure).
 *  shortcut: one figure for every year; add per-year quotas if carry-forward or service-based increases are needed. */
export async function typesFor(userId: number): Promise<(LeaveType & { default: number; custom: boolean })[]> {
  const sql = await db();
  const [types, [u]] = await Promise.all([getLeaveTypes(), sql<{ leave_quota: Record<string, number> }[]>`SELECT leave_quota FROM hr.users WHERE id = ${userId}`]);
  const q = u?.leave_quota ?? {};
  return types.map(t => ({ ...t, default: t.days, days: q[t.code] ?? t.days, custom: q[t.code] != null }));
}

/** Days per type this year: approved (used) and pending (waiting on HR). */
export async function balances(userId: number, year = dayOf(Date.now()).slice(0, 4)) {
  const sql = await db();
  const types = await typesFor(userId);
  // shortcut: a leave counts in the year it starts; split year-crossing leave into two applications if that matters
  const rows = await sql<{ type: string; status: string; days: number }[]>`
    SELECT type, status, SUM(days)::float8 days FROM hr.leaves
    WHERE user_id = ${userId} AND status IN ('approved','pending') AND start_day LIKE ${year + '-%'} GROUP BY type, status`;
  const get = (t: string, s: string) => rows.find(r => r.type === t && r.status === s)?.days ?? 0;
  return types.map(t => ({ ...t, used: get(t.code, 'approved'), pending: get(t.code, 'pending'),
    left: t.days ? t.days - get(t.code, 'approved') - get(t.code, 'pending') : null }));
}

/** Validate and store a leave application from an employee. Returns an error [message, status] or the new id. */
export async function applyLeave(userId: number, b: any, by?: { admin: number; force?: boolean }): Promise<{ id: number } | [string, number]> {
  const types = await typesFor(userId);
  const type: LeaveType | undefined = types.find(t => t.code === b?.type);
  if (!type) return ['Pick a leave type', 400];
  if (!isDay(b?.from) || !isDay(b?.to)) return ['Pick the first and last day of your leave', 400];
  const { from, to } = b as { from: string; to: string };
  const today = dayOf(Date.now());
  if (from > to) return ['The last day must be on or after the first day', 400];
  if ((Date.parse(to) - Date.parse(from)) / 864e5 + 1 > MAX_LEAVE_SPAN) return [`One application can cover up to ${MAX_LEAVE_SPAN} days`, 400];
  // HR logging leave (paper forms, sick calls) may go back a year; staff 30 days
  const back = by ? 366 : LEAVE_BACKDATE_DAYS;
  if (Date.parse(from) < Date.parse(today) - back * 864e5) return [by ? 'Leave can be logged up to a year back' : `Leave can be applied for up to ${back} days back`, 400];
  if (Date.parse(to) > Date.parse(today) + 400 * 864e5) return ['That is too far ahead', 400];
  const half = b?.half === 'am' || b?.half === 'pm' ? b.half as 'am' | 'pm' : null;
  if (half && from !== to) return ['A half day must be a single day', 400];
  const reason = String(b?.reason ?? '').trim().slice(0, 500);
  const days = leaveDays(from, to, half, await getWorkRules());
  if (!days) return ['Those dates are all rest days or holidays, so no leave is needed', 400];

  let photo: Buffer | null = null;
  if (b?.attachment != null) {
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.attachment));
    photo = m ? Buffer.from(m[1], 'base64') : null;
    if (!photo || photo.length > 1.5 * 1024 * 1024 || photo[0] !== 0xff || photo[1] !== 0xd8) return ['The document must be a photo under 1.5 MB', 400];
  }

  const sql = await db();
  return sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(7001, ${userId}::int)`; // one application at a time per person: overlap and balance checks can't race
    const [{ n }] = await tx`SELECT COUNT(*)::int n FROM hr.leaves WHERE user_id = ${userId} AND status = 'pending'`;
    if (!by && n >= 10) return ['You have 10 applications waiting for HR. Wait for some to be decided first.', 429] as [string, number];
    const clash = await tx`SELECT id FROM hr.leaves WHERE user_id = ${userId} AND status IN ('pending','approved')
                           AND start_day <= ${to} AND end_day >= ${from} AND NOT (${half}::text IS NOT NULL AND half IS NOT NULL AND half <> ${half})`;
    if (clash.length) return [by ? 'They already have leave on some of these days' : 'You already have leave on some of these days', 409] as [string, number];
    if (type.days) {
      const [{ taken }] = await tx`SELECT COALESCE(SUM(days), 0)::float8 taken FROM hr.leaves WHERE user_id = ${userId} AND type = ${type.code}
                                   AND status IN ('pending','approved') AND start_day LIKE ${from.slice(0, 4) + '-%'}`;
      // HR may knowingly go over (422 lets the form ask "log anyway?"); staff can't
      if (taken + days > type.days && !by?.force) return [`Only ${type.days - taken} day(s) of ${type.name} left this year`, by ? 422 : 400] as [string, number];
    }
    const file = photo ? `leave/${userId}_${Date.now()}.jpg` : null;
    if (file) await uploadPhoto(file, photo!); // inside the transaction: an upload failure leaves no row
    // logged by HR: approved straight away, recorded as decided by them
    const now = Date.now();
    const [{ id }] = await tx`INSERT INTO hr.leaves(user_id, type, start_day, end_day, half, days, reason, attachment, created, status, decided_by, decided_at, note)
      VALUES (${userId}, ${type.code}, ${from}, ${to}, ${half}, ${days}, ${reason}, ${file}, ${now},
              ${by ? 'approved' : 'pending'}, ${by?.admin ?? null}, ${by ? now : null}, ${by ? 'Logged by HR' : null}) RETURNING id`
      .catch(async e => { if (file) await deletePhotos([file]).catch(() => {}); throw e; });
    return { id };
  });
}
