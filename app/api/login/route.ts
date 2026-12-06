import { db, verify } from '@/lib/db';
import { startSession, bad } from '@/lib/auth';

const WINDOW = 15 * 60e3, MAX_FAILS = 10;

export async function POST(req: Request) {
  // Vercel/most proxies put the real client first; stored in the DB so the limit holds across serverless instances
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
  const now = Date.now();
  const { emp_no = '', password = '' } = await req.json().catch(() => ({}));
  const id = String(emp_no).trim();
  const key = `${ip}|${id.toLowerCase()}`; // per IP *and* ID: staff share the office IP, so one person's typos mustn't lock everyone out
  const sql = await db();
  const [f] = await sql`SELECT n, t FROM hr.login_fails WHERE ip = ${key}`;
  if (f && f.n >= MAX_FAILS && now - f.t < WINDOW) return bad('Too many attempts. Try again in 15 minutes.', 429);

  const [u] = await sql`SELECT id, role, pass FROM hr.users WHERE emp_no = ${id} AND active`;
  if (!u || !verify(String(password), u.pass)) {
    await sql`INSERT INTO hr.login_fails VALUES (${key}, 1, ${now})
              ON CONFLICT (ip) DO UPDATE SET n = CASE WHEN hr.login_fails.t < ${now - WINDOW} THEN 1 ELSE hr.login_fails.n + 1 END, t = ${now}`;
    return bad('Invalid employee ID or password', 401);
  }
  await sql`DELETE FROM hr.login_fails WHERE ip = ${key}`;
  await startSession(u.id);
  return Response.json({ role: u.role });
}
