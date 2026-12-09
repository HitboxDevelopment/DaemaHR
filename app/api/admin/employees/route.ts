import { db, dayOf, hash, randomPassword } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';

export async function GET() {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sql = await db();
  return Response.json(await sql`
    SELECT u.id, u.emp_no, u.name, u.department, u.active, u.field,
      (SELECT type FROM hr.punches WHERE user_id = u.id AND day = ${dayOf(Date.now())} AND type <> 'checkpoint' ORDER BY ts DESC LIMIT 1) AS last
    FROM hr.users u WHERE role = 'employee' ORDER BY u.active DESC, u.emp_no`);
}

/** Add one employee. Without a password a random one is generated and returned once, for HR to hand over. */
export async function POST(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const body = await req.json().catch(() => ({}));
  const [emp_no, name, department, pw] = ['emp_no', 'name', 'department', 'password'].map(k => String(body[k] ?? '').trim());
  if (!emp_no || !name) return bad('Employee ID and name are required');
  if (emp_no.length > 32 || name.length > 100 || department.length > 100) return bad('Employee ID, name or department is too long');
  if (pw && pw.length < 6) return bad('Password must be at least 6 characters');
  const password = pw || randomPassword();
  const sql = await db();
  const [row] = await sql`INSERT INTO hr.users (emp_no, name, department, pass, field, must_change_pw) VALUES (${emp_no}, ${name}, ${department}, ${hash(password)}, ${body.field === true}, true)
                          ON CONFLICT (emp_no) DO NOTHING RETURNING id`;
  if (!row) return bad(`Employee ID "${emp_no}" is already taken`, 409);
  return Response.json({ id: row.id, emp_no, name, password: pw ? null : password }, { headers: { 'Cache-Control': 'no-store' } });
}
