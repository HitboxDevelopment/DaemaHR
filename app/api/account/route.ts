import { db, hash, verify } from '@/lib/db';
import { apiUser, startSession, bad } from '@/lib/auth';

const WINDOW = 15 * 60e3, MAX_FAILS = 5;

/** Employee changes their own password: needs the current one; signs out their other devices. */
export async function POST(req: Request) {
  const me = await apiUser('employee');
  if (me instanceof Response) return me;
  const { current = '', next = '' } = await req.json().catch(() => ({}));
  if (typeof next !== 'string' || next.length < 8 || next.length > 200) return bad('New password must be 8–200 characters');
  if (next.trim().toLowerCase() === me.emp_no.toLowerCase()) return bad("Don't use your employee ID as your password");

  const sql = await db();
  const key = `pwchange|${me.id}`; // a stolen session must not be able to guess the current password
  const now = Date.now();
  const [f] = await sql`SELECT n, t FROM hr.login_fails WHERE ip = ${key}`;
  if (f && f.n >= MAX_FAILS && now - f.t < WINDOW) return bad('Too many attempts. Try again in 15 minutes.', 429);
  const [u] = await sql`SELECT pass FROM hr.users WHERE id = ${me.id}`;
  if (!verify(String(current), u.pass)) {
    await sql`INSERT INTO hr.login_fails VALUES (${key}, 1, ${now})
              ON CONFLICT (ip) DO UPDATE SET n = CASE WHEN hr.login_fails.t < ${now - WINDOW} THEN 1 ELSE hr.login_fails.n + 1 END, t = ${now}`;
    return bad('Current password is wrong', 403);
  }
  if (verify(next, u.pass)) return bad('Choose a password different from the current one');

  await sql.begin(async tx => {
    await tx`UPDATE hr.users SET pass = ${hash(next)}, must_change_pw = false WHERE id = ${me.id}`;
    await tx`DELETE FROM hr.sessions WHERE user_id = ${me.id}`; // other devices are signed out
    await tx`DELETE FROM hr.login_fails WHERE ip = ${key}`;
  });
  await startSession(me.id); // fresh token for this device
  return Response.json({ ok: true });
}
