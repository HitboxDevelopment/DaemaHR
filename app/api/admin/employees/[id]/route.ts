import { db, hash, randomPassword } from '@/lib/db';
import { deletePhotos } from '@/lib/storage';
import { balances } from '@/lib/leave';
import { cleanLeaveQuota } from '@/lib/hr';
import { getLeaveTypes } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';

async function target(params: Promise<{ id: string }>) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) return null;
  const sql = await db();
  const [u] = await sql<{ id: number; emp_no: string; name: string; department: string; active: boolean; field: boolean; created: number }[]>`
    SELECT id, emp_no, name, department, active, field, created FROM hr.users WHERE id = ${id} AND role = 'employee'`;
  return u ?? null;
}

/** One employee, for the edit page. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const u = await target(params);
  return u ? Response.json({ ...u, leave: await balances(u.id) }, { headers: { 'Cache-Control': 'no-store' } }) : bad('Not found', 404);
}

/** Change any of: emp_no, name, department, active, field, password (password: true generates one and returns it once). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const u = await target(params);
  if (!u) return bad('Not found', 404);
  const body = await req.json().catch(() => ({}));
  const text = (k: string) => body[k] == null ? undefined : String(body[k]).trim();
  const emp_no = text('emp_no'), name = text('name'), department = text('department');
  if (emp_no === '' || name === '') return bad('Employee ID and name are required');
  if ((emp_no?.length ?? 0) > 32 || (name?.length ?? 0) > 100 || (department?.length ?? 0) > 100) return bad('Employee ID, name or department is too long');
  const { active, field } = body;
  const password = body.password === true ? randomPassword() : body.password ? String(body.password) : null;
  if (password && password.length < 6) return bad('Password must be at least 6 characters');
  const quota = body.leaveQuota === undefined ? undefined : cleanLeaveQuota(body.leaveQuota, await getLeaveTypes());
  if (typeof quota === 'string') return bad(quota);

  const sql = await db();
  try {
    await sql`UPDATE hr.users SET
      emp_no = ${emp_no ?? u.emp_no}, name = ${name ?? u.name}, department = ${department ?? u.department},
      active = ${typeof active === 'boolean' ? active : u.active}, field = ${typeof field === 'boolean' ? field : u.field}
      ${password ? sql`, pass = ${hash(password)}, must_change_pw = true` : sql``}
      ${quota ? sql`, leave_quota = ${sql.json(quota)}` : sql``}
      WHERE id = ${u.id}`;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return bad(`Employee ID "${emp_no}" is already taken`, 409);
    throw e;
  }
  if (active === false || password) await sql`DELETE FROM hr.sessions WHERE user_id = ${u.id}`; // force re-login
  return Response.json({ ok: true, password: body.password === true ? password : null }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Permanently delete an inactive employee with all their check-ins, leave, selfies and documents. Body: { confirm: their employee ID }. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const u = await target(params);
  if (!u) return bad('Not found', 404);
  if (u.active) return bad('Deactivate this employee first', 409);
  const { confirm } = await req.json().catch(() => ({}));
  if (String(confirm ?? '').trim() !== u.emp_no) return bad(`Type the employee ID (${u.emp_no}) to confirm`);
  const sql = await db();
  const files = (await sql<{ f: string }[]>`
    SELECT photo AS f FROM hr.punches WHERE user_id = ${u.id} AND photo IS NOT NULL
    UNION ALL SELECT attachment FROM hr.leaves WHERE user_id = ${u.id} AND attachment IS NOT NULL`).map(r => r.f);
  // files first: if storage fails, the rows stay and HR can retry; the other way round would orphan the selfies
  for (let i = 0; i < files.length; i += 500) await deletePhotos(files.slice(i, i + 500));
  const [{ punches }] = await sql`SELECT count(*)::int AS punches FROM hr.punches WHERE user_id = ${u.id}`;
  await sql`DELETE FROM hr.users WHERE id = ${u.id}`; // sessions, punches and leave go with it (ON DELETE CASCADE)
  console.log(`employee ${u.emp_no} (#${u.id}) deleted by ${me.emp_no}: ${punches} check-ins, ${files.length} files`);
  return Response.json({ ok: true, punches, files: files.length });
}
