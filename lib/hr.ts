// Pure HR helpers (no DB) — imported by routes and by test.mjs.

export type PunchLike = { user_id: number; day: string; type: 'in' | 'out'; ts: number; emp_no?: string; name?: string; department?: string };
export type DaySummary = {
  emp_no?: string; name?: string; department?: string; day: string;
  first_in: number | null; last_out: number | null; hours: number; punches: number; open: number | null; status: string;
};

/** Minimal RFC4180 CSV parser (quotes, escaped quotes, CRLF, BOM). */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], f = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}

const csvCell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // block spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCSV = (rows: unknown[][]) => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');

/** Pair in/out punches per employee per day into worked hours. Input must be sorted by ts. */
export function summarize(punches: PunchLike[]): DaySummary[] {
  const map = new Map<string, Omit<DaySummary, 'hours' | 'status'> & { ms: number }>();
  for (const p of punches) {
    const k = p.user_id + '|' + p.day;
    let s = map.get(k);
    if (!s) map.set(k, s = { emp_no: p.emp_no, name: p.name, department: p.department, day: p.day, first_in: null, last_out: null, ms: 0, open: null, punches: 0 });
    s.punches++;
    if (p.type === 'in') { s.first_in ??= p.ts; s.open = p.ts; }
    else { s.last_out = p.ts; if (s.open != null) { s.ms += p.ts - s.open; s.open = null; } }
  }
  return [...map.values()].map(({ ms, ...s }) => ({
    ...s, hours: +(ms / 3600000).toFixed(2), status: s.open != null ? 'Not checked out' : 'Complete',
  }));
}

/** Map a CSV header row to column indexes; accepts common header spellings. */
export function employeeColumns(header: string[]) {
  const head = header.map(h => h.trim().toLowerCase().replace(/[^a-z]/g, ''));
  const col = (names: string[]) => head.findIndex(h => names.includes(h));
  return {
    no: col(['empno', 'employeeno', 'employeeid', 'id', 'staffid', 'staffno']),
    name: col(['name', 'fullname', 'employeename']),
    dept: col(['department', 'dept']),
    pw: col(['password']),
  };
}
