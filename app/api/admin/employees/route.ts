import { db, dayOf } from '@/lib/db';
import { apiUser } from '@/lib/auth';

export async function GET() {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sql = await db();
  return Response.json(await sql`
    SELECT u.id, u.emp_no, u.name, u.department, u.active,
      (SELECT type FROM hr.punches WHERE user_id = u.id AND day = ${dayOf(Date.now())} ORDER BY ts DESC LIMIT 1) AS last
    FROM hr.users u WHERE role = 'employee' ORDER BY u.active DESC, u.emp_no`);
}
