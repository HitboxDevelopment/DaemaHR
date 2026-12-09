import 'server-only';
import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db, type Role, type User } from './db';

export const SESSION_MS = 30 * 864e5;
const SECURE = process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== '0';

export async function currentUser(): Promise<User | null> {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) return null;
  const sql = await db();
  const [u] = await sql<User[]>`
    SELECT u.id, u.emp_no, u.name, u.department, u.role, u.field, u.must_change_pw FROM hr.sessions s JOIN hr.users u ON u.id = s.user_id
    WHERE s.token = ${sid} AND u.active AND s.created > ${Date.now() - SESSION_MS}`;
  return u ?? null;
}

export async function startSession(userId: number) {
  const token = crypto.randomBytes(32).toString('hex');
  const sql = await db();
  await sql`INSERT INTO hr.sessions VALUES (${token}, ${userId}, ${Date.now()})`;
  (await cookies()).set('sid', token, { httpOnly: true, sameSite: 'lax', secure: SECURE, path: '/', maxAge: SESSION_MS / 1000 });
}

export async function endSession() {
  const c = await cookies();
  const sql = await db();
  await sql`DELETE FROM hr.sessions WHERE token = ${c.get('sid')?.value ?? ''}`;
  c.delete('sid');
}

/** For pages: redirect to login unless signed in with the given role. */
export async function pageUser(role: Role) {
  const u = await currentUser();
  if (!u) redirect('/');
  if (u.role !== role) redirect(u.role === 'admin' ? '/admin' : '/app');
  return u;
}

/** For API routes: returns the user, or a Response to send back. */
export async function apiUser(role?: Role): Promise<User | Response> {
  const u = await currentUser();
  if (!u) return Response.json({ error: 'Please sign in' }, { status: 401 });
  if (role && u.role !== role) return Response.json({ error: role === 'admin' ? 'Admins only' : 'Employees only' }, { status: 403 });
  return u;
}

export const bad = (error: string, status = 400) => Response.json({ error }, { status });
