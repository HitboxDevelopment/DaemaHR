import type { Flag, PunchType, SiteMatch } from '@/lib/hr';

export type Emp = { id: number; emp_no: string; name: string; department: string; active: boolean; field: boolean; last: 'in' | 'out' | null };
export type Punch = {
  id: number; user_id: number; type: PunchType; place: string | null; note: string | null; ts: number; day: string; lat: number; lng: number; acc: number | null;
  photo: string | null; photo_url: string | null; emp_no: string; name: string;
  ua: string | null; ip: string | null; gps_age: number | null; site: SiteMatch | null; flags: Flag[];
};
export type Summary = { user_id: number; emp_no: string; name: string; department: string; day: string; first_in: number | null; last_out: number | null; hours: number; open: number | null; status: string };
export type Stats = { day: string; total: number; present: number; onDuty: number; hours: number; flagged: number; summary: Summary[]; recent: Punch[]; trend: { day: string; n: number }[] };
