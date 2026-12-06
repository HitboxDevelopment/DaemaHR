import { db, getRetentionDays, setRetentionDays } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';
import { runCleanup } from '@/lib/cleanup';

export async function GET() {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sql = await db();
  const [[stats], retentionDays] = await Promise.all([
    sql`SELECT COUNT(*) photos, MIN(ts) oldest FROM hr.punches WHERE photo IS NOT NULL`,
    getRetentionDays(),
  ]);
  return Response.json({ retentionDays, ...stats });
}

/** { retentionDays } to save the setting; { cleanNow: true } to run the cleanup immediately. */
export async function POST(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const { retentionDays, cleanNow } = await req.json().catch(() => ({}));
  if (retentionDays != null) {
    if (!Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > 3650) return bad('Retention must be 0–3650 days (0 = keep forever)');
    await setRetentionDays(retentionDays);
  }
  return Response.json(cleanNow ? await runCleanup() : { ok: true });
}
