import { db } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';
import { txRange, loadTransactions } from '@/lib/transactions';

/** Attendance Transactions report (DAEMA's monthly format) as JSON for the printable page. */
export async function GET(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams;
  const range = txRange(sp);
  if (typeof range === 'string') return bad(range);
  const sql = await db();
  const [{ groups, rules }, departments] = [
    await loadTransactions(range.from, range.to, Number(sp.get('emp')) || null, sp.get('dept') || null),
    (await sql`SELECT DISTINCT department FROM hr.users WHERE role = 'employee' AND department <> '' ORDER BY 1`).map(r => r.department as string),
  ];
  return Response.json({ ...range, rules, departments, groups }, { headers: { 'Cache-Control': 'no-store' } });
}
