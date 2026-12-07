import { db, getRetentionDays, setRetentionDays, getAttendanceDays, setAttendanceDays, MIN_ATTENDANCE_DAYS, getSites, setSites } from '@/lib/db';
import { cleanSites } from '@/lib/hr';
import { apiUser, bad } from '@/lib/auth';
import { runCleanup } from '@/lib/cleanup';

export async function GET() {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sql = await db();
  const [[stats], [{ oldestPunch }], retentionDays, attendanceDays, sites] = await Promise.all([
    sql`SELECT COUNT(*) photos, MIN(ts) oldest FROM hr.punches WHERE photo IS NOT NULL`,
    sql`SELECT MIN(ts) "oldestPunch" FROM hr.punches`,
    getRetentionDays(),
    getAttendanceDays(),
    getSites(),
  ]);
  return Response.json({ retentionDays, attendanceDays, minAttendanceDays: MIN_ATTENDANCE_DAYS, sites, oldestPunch, ...stats });
}

/** { retentionDays }, { attendanceDays } and/or { sites } to save settings; { cleanNow: true } to run the cleanup immediately. */
export async function POST(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const { retentionDays, attendanceDays, sites, cleanNow } = await req.json().catch(() => ({}));
  if (sites !== undefined) {
    const clean = cleanSites(sites);
    if (typeof clean === 'string') return bad(clean);
    await setSites(clean);
  }
  if (retentionDays != null) {
    if (!Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > 3650) return bad('Retention must be 0–3650 days (0 = keep forever)');
    await setRetentionDays(retentionDays);
  }
  if (attendanceDays != null) {
    if (!Number.isInteger(attendanceDays) || (attendanceDays !== 0 && (attendanceDays < MIN_ATTENDANCE_DAYS || attendanceDays > 7300)))
      return bad(`Attendance records must be kept ${MIN_ATTENDANCE_DAYS}–7300 days (0 = keep forever)`);
    await setAttendanceDays(attendanceDays);
  }
  return Response.json(cleanNow ? await runCleanup() : { ok: true });
}
