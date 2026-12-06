import crypto from 'node:crypto';
import { db, hash } from '@/lib/db';
import { apiUser, bad } from '@/lib/auth';
import { parseCSV, employeeColumns } from '@/lib/hr';

export async function POST(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const text = await req.text();
  if (text.length > 4e6) return bad('File too large (4 MB max)', 413);
  const rows = parseCSV(text);
  if (!rows.length) return bad('The file is empty');
  const c = employeeColumns(rows[0]);
  if (c.no < 0 || c.name < 0) return bad('CSV needs columns: emp_no, name (optional: department, password)');

  let created = 0, updated = 0;
  const errors: string[] = [];
  const credentials: { emp_no: string; name: string; password: string }[] = []; // new accounts with a generated password, shown to HR once
  const sql = await db();
  await sql.begin(async tx => {
    for (const [i, r] of rows.slice(1).entries()) {
      const line = i + 2, cell = (n: number) => (n >= 0 ? r[n] ?? '' : '').trim();
      const no = cell(c.no), name = cell(c.name), dept = cell(c.dept), pw = cell(c.pw);
      if (!no || !name) { errors.push(`Row ${line}: missing employee number or name`); continue; }
      const [ex] = await tx`SELECT id, role FROM hr.users WHERE emp_no = ${no}`;
      if (ex?.role === 'admin') { errors.push(`Row ${line}: "${no}" is reserved`); continue; }
      if (ex) {
        await tx`UPDATE hr.users SET name = ${name}, department = ${dept}, active = true WHERE id = ${ex.id}`;
        if (pw) await tx`UPDATE hr.users SET pass = ${hash(pw)} WHERE id = ${ex.id}`;
        updated++;
      } else {
        const password = pw || crypto.randomBytes(6).toString('base64url');
        await tx`INSERT INTO hr.users (emp_no, name, department, pass) VALUES (${no}, ${name}, ${dept}, ${hash(password)})`;
        if (!pw) credentials.push({ emp_no: no, name, password });
        created++;
      }
    }
  });
  return Response.json({ created, updated, errors, credentials }, { headers: { 'Cache-Control': 'no-store' } });
}
