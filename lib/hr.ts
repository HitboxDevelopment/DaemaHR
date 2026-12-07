// Pure HR helpers (no DB) — imported by routes and by test.mjs.

export type PunchLike = { user_id: number; day: string; type: 'in' | 'out'; ts: number; emp_no?: string; name?: string; department?: string };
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
export function auditPunches<T extends AuditPunch>(punches: T[], sites: Site[], sharedDevices: Record<string, { id: number; name: string }[]> = {}) {
  const last = new Map<number, T>();
  return punches.map(p => {
    const flags: Flag[] = [];
    const site = sites.length ? matchSite(p.lat, p.lng, sites) : null;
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
      if (p.type === 'out' && prev.type === 'in' && p.day === prev.day) {
        if (dt < 5 * 60e3) flags.push({ code: 'short', text: `Checked out ${mins(dt)} min after checking in` });
        else if (dt > 14 * 3600e3) flags.push({ code: 'long', text: `Shift of ${(dt / 3600e3).toFixed(1)} h` });
      }
    }
    last.set(p.user_id, p);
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
export const NOTICE_VERSION = '2026-12-07';
