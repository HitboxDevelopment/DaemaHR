import { db, hash } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) return bad('Not found', 404);
  const sql = await db();
  const [u] = await sql`SELECT 1 FROM hr.users WHERE id = ${id} AND role = 'employee'`;
  if (!u) return bad('Not found', 404);
  const { active, password, field } = await req.json().catch(() => ({}));
  if (password != null && String(password).length < 6) return bad('Password must be at least 6 characters');
  if (typeof active === 'boolean') await sql`UPDATE hr.users SET active = ${active} WHERE id = ${id}`;
  if (typeof field === 'boolean') await sql`UPDATE hr.users SET field = ${field} WHERE id = ${id}`;
  if (password) await sql`UPDATE hr.users SET pass = ${hash(String(password))} WHERE id = ${id}`;
  if (active === false || password) await sql`DELETE FROM hr.sessions WHERE user_id = ${id}`; // force re-login
  return Response.json({ ok: true });
}
