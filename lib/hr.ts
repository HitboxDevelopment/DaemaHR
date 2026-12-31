// Pure HR helpers (no DB) — imported by routes and by test.mjs.

export type PunchType = 'in' | 'out' | 'checkpoint';
export type PunchLike = { user_id: number; day: string; type: PunchType; ts: number; emp_no?: string; name?: string; department?: string };
export type DaySummary = {
  user_id: number; emp_no?: string; name?: string; department?: string; day: string;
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
    if (p.type === 'checkpoint') continue; // checkpoints are logged during a shift; they don't open or close one
    const k = p.user_id + '|' + p.day;
    let s = map.get(k);
    if (!s) map.set(k, s = { user_id: p.user_id, emp_no: p.emp_no, name: p.name, department: p.department, day: p.day, first_in: null, last_out: null, ms: 0, open: null, punches: 0 });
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

// --- work sites (geofences) ---
export type Site = { name: string; lat: number; lng: number; radius: number };
export type SiteMatch = { name: string; distance: number; inside: boolean };

/** Great-circle distance in metres (haversine). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

/** The site a point is inside (nearest if several), else the nearest site; null when no sites are set up. */
export function matchSite(lat: number, lng: number, sites: Site[]): SiteMatch | null {
  let best: SiteMatch | null = null;
  for (const s of sites) {
    const distance = Math.round(distanceM(lat, lng, s.lat, s.lng)), inside = distance <= s.radius;
    if (!best || (inside && !best.inside) || (inside === best.inside && distance < best.distance)) best = { name: s.name, distance, inside };
  }
  return best;
}

/** Validate admin-entered sites; returns an error message or the cleaned list. */
export function cleanSites(input: unknown): Site[] | string {
  if (!Array.isArray(input) || input.length > 20) return 'Up to 20 sites';
  const out: Site[] = [];
  for (const x of input) {
    const name = String(x?.name ?? '').trim(), [lat, lng, radius] = [x?.lat, x?.lng, x?.radius].map(Number);
    if (!name || name.length > 60) return 'Each site needs a name (max 60 characters)';
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return `"${name}": invalid coordinates`;
    if (!(radius >= 10 && radius <= 5000)) return `"${name}": radius must be 10–5000 m`;
    out.push({ name, lat, lng, radius: Math.round(radius) });
  }
  return out;
}

// --- data-quality flags ---
export type Flag = { code: 'gps' | 'fake' | 'stale' | 'desktop' | 'offsite' | 'travel' | 'shared' | 'short' | 'long'; text: string };
export type AuditPunch = PunchLike & { id: number; lat: number; lng: number; acc: number | null; device?: string | null; gps_age?: number | null; ua?: string | null };

/** Phones and tablets have GPS; desktop browsers locate by Wi-Fi/IP, which can be kilometres off. */
export const isMobileUA = (ua: string) => /Mobi|Android|iPhone|iPad|iPod/i.test(ua);

export const fmtDist = (m: number) => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
const mins = (ms: number) => Math.round(ms / 60000);

/**
 * Heuristics for check-ins that may not be what they seem. They flag, never block: GPS indoors is often weak,
 * and all phone-reported values (accuracy, fix age, device id) could be faked by a determined user.
 * `punches` must be sorted by ts; `sharedDevices` maps a device id to every employee who has used it.
 */
export function auditPunches<T extends AuditPunch>(punches: T[], sites: Site[], sharedDevices: Record<string, { id: number; name: string }[]> = {},
  fieldStaff: Set<number> = new Set()) {
  const last = new Map<number, T>(), lastShift = new Map<number, T>();
  return punches.map(p => {
    const flags: Flag[] = [];
    // field staff work away from the office: no site match, so no off-site flag
    const site = sites.length && !fieldStaff.has(p.user_id) && p.type !== 'checkpoint' ? matchSite(p.lat, p.lng, sites) : null;
    if (p.acc == null) flags.push({ code: 'gps', text: 'No GPS accuracy reported' });
    else if (p.acc > 100) flags.push({ code: 'gps', text: `Weak GPS (±${fmtDist(p.acc)})` });
    else if (p.acc < 1) flags.push({ code: 'fake', text: 'GPS suspiciously exact (±0 m), possible fake-location app' });
    if (p.ua && !isMobileUA(p.ua)) flags.push({ code: 'desktop', text: 'Checked in from a computer: location is from Wi-Fi/IP, not GPS, and can be kilometres off' });
    if (p.gps_age != null && p.gps_age > 120) flags.push({ code: 'stale', text: `Location was ${Math.round(p.gps_age / 60)} min old when taken` });
    if (site && !site.inside) flags.push({ code: 'offsite', text: `Off-site: ${fmtDist(site.distance)} from ${site.name}` });
    const others = p.device ? (sharedDevices[p.device] ?? []).filter(o => o.id !== p.user_id).map(o => o.name) : [];
    if (others.length) flags.push({ code: 'shared', text: `Same phone also used by ${others.join(', ')}` });

    const prev = last.get(p.user_id);
    if (prev) {
      const d = distanceM(prev.lat, prev.lng, p.lat, p.lng), dt = p.ts - prev.ts;
      if (d > 1000 && d / Math.max(dt / 1000, 1) > 55) flags.push({ code: 'travel', text: `Moved ${fmtDist(d)} in ${Math.max(mins(dt), 1)} min since the previous punch` });
    }
    const open = lastShift.get(p.user_id);
    if (prev && open) {
      const dt = p.ts - open.ts;
      if (p.type === 'out' && open.type === 'in' && p.day === open.day) {
        if (dt < 5 * 60e3) flags.push({ code: 'short', text: `Checked out ${mins(dt)} min after checking in` });
        else if (dt > 14 * 3600e3) flags.push({ code: 'long', text: `Shift of ${(dt / 3600e3).toFixed(1)} h` });
      }
    }
    last.set(p.user_id, p);
    if (p.type !== 'checkpoint') lastShift.set(p.user_id, p);
    return { ...p, site, flags };
  });
}

/** "iPhone · Safari" style label from a user agent. */
export function deviceLabel(ua: string | null | undefined) {
  if (!ua) return 'Unknown device';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows PC'
    : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux PC' : 'Unknown OS';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${os} · ${br}`;
}

/** Bump when the privacy notice changes materially: every employee is shown it again before their next check-in. */
export const NOTICE_VERSION = '2026-12-09'; // bumped for leave applications and MC uploads

/** Why the live camera did not start, from the getUserMedia error name ('Unsupported' when the browser has no camera API). */
export const cameraProblem = (name: string) => ({
  NotAllowedError: 'Camera access is blocked. Allow the camera for this site in your browser, and for the browser in your phone settings.',
  NotFoundError: 'No camera was found on this device.',
  NotReadableError: 'The camera is in use by another app. Close it (e.g. a video call).',
  Unsupported: 'This browser cannot use the camera. Open this page in Chrome or Safari, not inside WhatsApp or another app.',
} as Record<string, string>)[name] ?? `The camera could not start (${name}).`;

/** Human-friendly check-in ID shown to staff and HR, e.g. CHK-000123; `parseCheckinId` accepts "CHK-123", "chk123" or "123". */
export const checkinId = (id: number) => `CHK-${String(id).padStart(6, '0')}`;
export const parseCheckinId = (q: string) => { const m = /^(?:chk-?)?0*(\d{1,15})$/i.exec(q.trim()); return m ? Number(m[1]) : null; };

// --- working hours and the "Attendance Transactions" report ---

export type Holiday = { date: string; name: string };
/**
 * start / end: "HH:MM" shift (in before start or it's Late; out after end counts as OT); breakMin: unpaid break deducted
 * from Actual; otAfter: OT shorter than this many minutes isn't counted; workDays: 0=Sun … 6=Sat.
 */
export type WorkRules = { start: string; end: string; breakMin: number; otAfter: number; workDays: number[]; holidays: Holiday[] };
export const DEFAULT_RULES: WorkRules = { start: '08:30', end: '17:30', breakMin: 0, otAfter: 0, workDays: [1, 2, 3, 4, 5], holidays: [] };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

/** Validate admin-entered working-hours rules; returns an error message or the cleaned rules. */
export function cleanWorkRules(x: any): WorkRules | string {
  const start = String(x?.start ?? '');
  if (!HHMM.test(start)) return 'Work start must be a time like 08:30';
  const end = String(x?.end ?? '');
  if (!HHMM.test(end)) return 'Work end must be a time like 17:30';
  // shortcut: day shifts only; a shift past midnight would need the punch "day" to follow the shift instead of the date
  if (end <= start) return 'Work must end after it starts, on the same day';
  const breakMin = Number(x?.breakMin);
  if (!Number.isInteger(breakMin) || breakMin < 0 || breakMin > 240) return 'Break must be 0–240 minutes';
  const otAfter = Number(x?.otAfter ?? 0);
  if (!Number.isInteger(otAfter) || otAfter < 0 || otAfter > 240) return 'Minimum OT must be 0–240 minutes';
  const workDays = [...new Set<number>((Array.isArray(x?.workDays) ? x.workDays : []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (!workDays.length) return 'Pick at least one working day';
  if (!Array.isArray(x?.holidays) || x.holidays.length > 300) return 'Up to 300 holidays';
  const holidays: Holiday[] = [];
  for (const h of x.holidays) {
    if (!isDate(h?.date)) return 'Each holiday needs a valid date';
    holidays.push({ date: h.date, name: String(h?.name ?? '').trim().slice(0, 60) || 'Public holiday' });
  }
  holidays.sort((a, b) => a.date.localeCompare(b.date));
  return { start, end, breakMin, otAfter, workDays, holidays };
}

export type TxEmployee = { id: number; emp_no: string; name: string; department: string; created: number | null };
export type TxRow = {
  date: string; status: 'Present' | 'IN' | 'Absent'; first_in: number | null; last_out: number | null;
  durationMin: number | null; breakMin: number | null; actualMin: number | null; lateHours: number; otMin: number; remark: string;
  leave: number; // days of approved leave on this date: 0, 0.5 or 1
};
export type TxGroup = { employee: TxEmployee; rows: TxRow[]; total: { present: number; absent: number; leave: number; actualMin: number; lateHours: number; otMin: number } };

/** "HH:MM" from minutes, e.g. 589 → "09:49". */
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const minutesOfDay = (ts: number, tz: string) => {
  const [h, m] = new Date(ts).toLocaleTimeString('en-GB', { timeZone: tz, hour12: false }).split(':').map(Number);
  return (h % 24) * 60 + m;
};
const dayOfDate = (ts: number, tz: string) => new Date(ts).toLocaleDateString('en-CA', { timeZone: tz });

/**
 * One row per employee per day, newest first, like DAEMA's paper "Attendance Transactions" report: days with
 * punches are Present (or IN while no check-out yet); working days without any are Absent, except holidays,
 * `today` and later days, and days before the employee was added. `punches` must be sorted by ts.
 */
export function attendanceTransactions(emps: TxEmployee[], punches: PunchLike[], from: string, to: string,
  today: string, rules: WorkRules, tz: string, leaves: LeaveSpan[] = []): TxGroup[] {
  const holiday = new Map(rules.holidays.map(h => [h.date, h.name]));
  const onLeave = (user: number, date: string) => leaves.find(l => l.user_id === user && l.start_day <= date && l.end_day >= date);
  const leaveRemark = (l: LeaveSpan) => l.type + (l.half ? ` (½ ${l.half.toUpperCase()})` : '');
  const days: string[] = [];
  for (let t = Date.parse(from + 'T00:00Z'); t <= Date.parse(to + 'T00:00Z'); t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
  const sums = new Map(summarize(punches).map(s => [s.user_id + '|' + s.day, s]));
  const stops = new Map<string, number>(); // checkpoints per employee per day, for field staff
  for (const p of punches) if (p.type === 'checkpoint') stops.set(p.user_id + '|' + p.day, (stops.get(p.user_id + '|' + p.day) ?? 0) + 1);
  const withStops = (remark: string, n = 0) => [remark, n && `${n} checkpoint${n > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
  const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
  const startMin = toMin(rules.start), endMin = toMin(rules.end);

  return emps.map(employee => {
    const since = employee.created ? dayOfDate(employee.created, tz) : from;
    const rows: TxRow[] = [];
    for (const date of days) {
      const s = sums.get(employee.id + '|' + date);
      const workDay = rules.workDays.includes(new Date(date + 'T00:00Z').getUTCDay()) && !holiday.has(date);
      if (!s) {
        const l = workDay ? onLeave(employee.id, date) : undefined;
        // today is not over yet: no Absent until tomorrow, unless it's approved leave
        if (workDay && (l || date < today) && date >= since) {
          rows.push({ date, status: 'Absent', first_in: null, last_out: null, durationMin: null, breakMin: null, actualMin: null, lateHours: 0, otMin: 0, remark: l ? leaveRemark(l) : '', leave: l ? (l.half ? 0.5 : 1) : 0 });
        }
        continue;
      }
      const done = s.open == null && s.first_in != null && s.last_out != null;
      const durationMin = done ? Math.floor((s.last_out! - s.first_in!) / 60000) : null;
      const brk = done && rules.breakMin ? Math.min(rules.breakMin, durationMin!) : null;
      const late = s.first_in != null && workDay ? Math.max(0, minutesOfDay(s.first_in, tz) - startMin) : 0;
      const actualMin = durationMin == null ? null : durationMin - (brk ?? 0);
      // OT: on a working day, time after the shift ends; on a rest day or holiday, all of it
      const ot = !done ? 0 : workDay ? Math.max(0, minutesOfDay(s.last_out!, tz) - endMin) : actualMin!;
      const otMin = ot >= Math.max(rules.otAfter, 1) ? ot : 0;
      rows.push({
        date, status: done ? 'Present' : 'IN', first_in: s.first_in, last_out: done ? s.last_out : null,
        durationMin, breakMin: brk, actualMin, lateHours: +(late / 60).toFixed(2), otMin,
        ...(l => ({ remark: withStops(holiday.get(date) ?? (l ? leaveRemark(l) : workDay ? '' : 'Rest day'), stops.get(employee.id + '|' + date)), leave: l ? (l.half ? 0.5 : 1) : 0 }))(workDay ? onLeave(employee.id, date) : undefined),
      });
    }
    rows.reverse();
    return {
      employee, rows,
      total: {
        present: rows.filter(r => r.status !== 'Absent').length, absent: rows.filter(r => r.status === 'Absent' && !r.leave).length,
        leave: rows.reduce((a, r) => a + r.leave, 0),
        actualMin: rows.reduce((a, r) => a + (r.actualMin ?? 0), 0), lateHours: +rows.reduce((a, r) => a + r.lateHours, 0).toFixed(2), otMin: rows.reduce((a, r) => a + r.otMin, 0),
      },
    };
  });
}

export const COMPANY = 'Daewoo Electronics Sales & Services (M) Sdn Bhd';

// --- leave ---

export type LeaveType = { code: string; name: string; days: number; doc: boolean }; // days: yearly entitlement, 0 = no limit
export const DEFAULT_LEAVE_TYPES: LeaveType[] = [
  { code: 'AL', name: 'Annual leave', days: 12, doc: false },
  { code: 'MC', name: 'Medical leave', days: 14, doc: true },
  { code: 'EL', name: 'Emergency leave', days: 3, doc: false },
  { code: 'UL', name: 'Unpaid leave', days: 0, doc: false },
  { code: 'ML', name: 'Maternity leave', days: 98, doc: true },
  { code: 'PL', name: 'Paternity leave', days: 7, doc: false },
];
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type LeaveSpan = { user_id: number; type: string; start_day: string; end_day: string; half: 'am' | 'pm' | null };
export const MAX_LEAVE_SPAN = 120;   // calendar days in one application (maternity is 98)
export const LEAVE_BACKDATE_DAYS = 30; // MC is often applied for after the fact

export const leaveId = (id: number) => `LV-${String(id).padStart(6, '0')}`;
export const parseLeaveId = (q: string) => { const m = /^lv-?0*(\d{1,15})$/i.exec(q.trim()); return m ? Number(m[1]) : null; };

export function cleanLeaveTypes(x: any): LeaveType[] | string {
  if (!Array.isArray(x) || !x.length || x.length > 20) return 'Add 1–20 leave types';
  const out: LeaveType[] = [];
  for (const t of x) {
    const code = String(t?.code ?? '').trim().toUpperCase(), name = String(t?.name ?? '').trim().slice(0, 40), days = Number(t?.days);
    if (!/^[A-Z]{1,4}$/.test(code)) return 'Each leave code must be 1–4 letters, like AL';
    if (out.some(o => o.code === code)) return `Leave code ${code} is used twice`;
    if (!name) return `Give leave type ${code} a name`;
    if (!Number.isInteger(days) || days < 0 || days > 365) return `Days per year for ${code} must be 0–365`;
    out.push({ code, name, days, doc: !!t?.doc });
  }
  return out;
}

/** Clean HR's per-employee quotas: known type codes only, 0–366 days in half days; blank removes the override. */
export function cleanLeaveQuota(x: unknown, types: LeaveType[]): Record<string, number> | string {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return 'Leave entitlement must be a list of days per type';
  const out: Record<string, number> = {};
  for (const [code, v] of Object.entries(x)) {
    if (v === null || v === '') continue;
    const t = types.find(t => t.code === code);
    if (!t) return `Unknown leave type ${code}`;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 366 || n * 2 !== Math.round(n * 2)) return `${t.name}: enter 0–366 days (half days allowed)`;
    if (n !== t.days) out[code] = n; // same as the default: no override
  }
  return out;
}

/** Working days a leave uses: holidays and rest days are free; a half day is 0.5. */
export function leaveDays(from: string, to: string, half: 'am' | 'pm' | null, rules: WorkRules) {
  const holidays = new Set(rules.holidays.map(h => h.date));
  let n = 0;
  for (let t = Date.parse(from + 'T00:00Z'); t <= Date.parse(to + 'T00:00Z'); t += 864e5) {
    const d = new Date(t);
    if (rules.workDays.includes(d.getUTCDay()) && !holidays.has(d.toISOString().slice(0, 10))) n++;
  }
  return half && from === to ? n / 2 : n;
}

export const PUNCH_LABEL: Record<PunchType, string> = { in: 'Check in', out: 'Check out', checkpoint: 'Checkpoint' };

export const MY_STATES = ['Johor', 'Kedah', 'Kelantan', 'Malacca', 'Negeri Sembilan', 'Pahang', 'Penang', 'Perak', 'Perlis', 'Sabah', 'Sarawak',
  'Selangor', 'Terengganu', 'Kuala Lumpur', 'Labuan', 'Putrajaya'] as const;
export type HolidaySuggestion = Holiday & { tentative: boolean };

/** Public holidays for one year and state from Google's Malaysia holiday calendar (iCalendar text). Skips observances and other states' holidays. */
export function parseHolidayFeed(ics: string, year: number, state: string): HolidaySuggestion[] {
  const text = ics.replace(/\r?\n[ \t]/g, ''); // unfold long lines
  const byDate = new Map<string, HolidaySuggestion>();
  for (const ev of text.split('BEGIN:VEVENT').slice(1)) {
    const get = (k: string) => new RegExp(`^${k}[^:\\n]*:(.*)$`, 'm').exec(ev)?.[1].trim().replace(/\\([,;\\])/g, '$1') ?? '';
    const d = /^(\d{4})(\d{2})(\d{2})$/.exec(get('DTSTART'));
    const desc = get('DESCRIPTION'), where = /^Public holiday(?: in ([^\\]*))?/.exec(desc);
    if (!d || Number(d[1]) !== year || !where) continue; // observances (Valentine's Day etc.) aren't days off
    if (where[1] && !where[1].split(',').map(s => s.trim()).includes(state)) continue;
    const date = `${d[1]}-${d[2]}-${d[3]}`, tentative = /tentative/i.test(desc + get('SUMMARY'));
    const name = get('SUMMARY').replace(/\s*\((regional holiday|tentative)\)/gi, '').trim();
    const prev = byDate.get(date);
    byDate.set(date, prev ? { date, name: `${prev.name} / ${name}`.slice(0, 60), tentative: prev.tentative || tentative } : { date, name: name.slice(0, 60), tentative });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
