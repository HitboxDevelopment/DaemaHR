import { db } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';
import { applyLeave, balances } from '@/lib/leave';
import { signedPhotoUrls } from '@/lib/storage';

const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

/** Leave applications for HR: ?status=pending (default) | all | approved…, optional ?emp=id. */
export async function GET(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams;
  const status = sp.get('status') ?? 'pending', emp = Number(sp.get('emp')) || null;
  if (status !== 'all' && !STATUSES.includes(status)) return bad('Unknown status');
  const sql = await db();
  const rows = await sql`
    SELECT l.id, l.user_id, l.type, l.start_day, l.end_day, l.half, l.days::float8 days, l.reason, l.attachment, l.status, l.created,
           l.decided_at, l.note, u.emp_no, u.name, u.department, d.name decided_by
    FROM hr.leaves l JOIN hr.users u ON u.id = l.user_id LEFT JOIN hr.users d ON d.id = l.decided_by
    WHERE ${status === 'all' ? sql`true` : sql`l.status = ${status}`} ${emp ? sql`AND l.user_id = ${emp}` : sql``}
    ORDER BY ${status === 'pending' ? sql`l.created` : sql`l.start_day DESC, l.id DESC`} LIMIT 200`;
  const files = rows.flatMap(r => r.attachment ?? []);
  const urls = files.length ? await signedPhotoUrls(files).catch(e => (console.error(e), [])) : [];
  let i = 0;
  // pending: show each person's balance, for the year the leave starts in, so HR can see what approving leaves them with
  const key = (r: typeof rows[number]) => `${r.user_id}|${r.start_day.slice(0, 4)}`;
  const bal = new Map<string, Awaited<ReturnType<typeof balances>>>();
  if (status === 'pending') for (const r of rows) if (!bal.has(key(r))) bal.set(key(r), await balances(r.user_id, r.start_day.slice(0, 4)));
  return Response.json(rows.map(r => ({
    ...r, attachment_url: r.attachment ? urls[i++] ?? null : null, attachment: !!r.attachment,
    balance: bal.get(key(r))?.find(b => b.code === r.type) ?? null,
  })), { headers: { 'Cache-Control': 'no-store' } });
}

/** Decide a pending application: {id, decision: 'approved' | 'rejected', note?}.
 *  Or log leave for someone (paper form, sick call): {log: {user_id, type, from, to, half?, reason?, attachment?}, force?}: approved at once. */
export async function POST(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const body = await req.json().catch(() => ({}));
  if (body?.log) {
    const sql = await db();
    const [u] = await sql`SELECT id FROM hr.users WHERE id = ${Number(body.log.user_id) || 0} AND role = 'employee'`;
    if (!u) return bad('Pick an employee');
    const r = await applyLeave(u.id, body.log, { admin: me.id, force: body.force === true });
    if (Array.isArray(r)) return bad(...r);
    console.log(`leave ${r.id} logged for user ${u.id} by admin ${me.id}`);
    return Response.json(r);
  }
  const { id, decision, note } = body;
  if (decision !== 'approved' && decision !== 'rejected') return bad('Approve or reject');
  const sql = await db();
  const r = await sql`UPDATE hr.leaves SET status = ${decision}, decided_by = ${me.id}, decided_at = ${Date.now()},
                        note = ${String(note ?? '').trim().slice(0, 300) || null}
                      WHERE id = ${Number(id) || 0} AND status = 'pending' RETURNING id`;
  if (!r.length) return bad('This application was already decided or cancelled', 409);
  console.log(`leave ${id} ${decision} by admin ${me.id}`);
  return Response.json({ ok: true });
}
