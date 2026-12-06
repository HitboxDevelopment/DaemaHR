import { db, dayOf, timeOf, type Punch } from '@/lib/db';
import { apiUser } from '@/lib/auth';
import { summarize, toCSV } from '@/lib/hr';

const isDay = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function GET(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams;
  const from = isDay(sp.get('from')) ? sp.get('from')! : dayOf(Date.now());
  const to = isDay(sp.get('to')) ? sp.get('to')! : from;
  const kind = sp.get('kind') === 'punches' ? 'punches' : 'hours';
  const sql = await db();
  const rows = await sql<Punch[]>`SELECT p.*, u.emp_no, u.name, u.department FROM hr.punches p JOIN hr.users u ON u.id = p.user_id
                                  WHERE p.day BETWEEN ${from} AND ${to} ORDER BY u.emp_no, p.ts`;
  const origin = new URL(req.url).origin;
  const out = kind === 'punches'
    ? [['Employee No', 'Name', 'Department', 'Date', 'Time', 'Type', 'Latitude', 'Longitude', 'Accuracy (m)', 'Map', 'Photo'],
      ...rows.map(r => [r.emp_no, r.name, r.department, r.day, timeOf(r.ts), r.type === 'in' ? 'Check In' : 'Check Out',
        r.lat, r.lng, r.acc && Math.round(r.acc), `https://maps.google.com/?q=${r.lat},${r.lng}`,
        r.photo ? `${origin}/photos/${r.photo}` : '(photo expired)'])]
    : [['Employee No', 'Name', 'Department', 'Date', 'First In', 'Last Out', 'Hours Worked', 'Punches', 'Status'],
      ...summarize(rows).map(s => [s.emp_no, s.name, s.department, s.day, s.first_in && timeOf(s.first_in),
        s.last_out && timeOf(s.last_out), s.hours, s.punches, s.status])];
  return new Response(toCSV(out), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="daema-${kind}-${from}_to_${to}.csv"`,
    },
  });
}
