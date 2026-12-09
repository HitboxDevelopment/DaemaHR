import { apiUser } from '@/lib/auth';
import { MY_STATES, parseHolidayFeed } from '@/lib/hr';

// Google's public "Holidays in Malaysia" calendar: free, no key. Fixed URL, so nothing user-supplied is fetched.
const FEED = 'https://calendar.google.com/calendar/ical/en.malaysia%23holiday%40group.v.calendar.google.com/public/basic.ics';

/** Suggested public holidays for a year and state, for HR to review before adding to the work rules. */
export async function GET(req: Request) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams, year = Number(sp.get('year')), state = sp.get('state') ?? '';
  const now = new Date().getFullYear();
  if (!Number.isInteger(year) || year < now - 1 || year > now + 2) return Response.json({ error: `Pick a year from ${now - 1} to ${now + 2}` }, { status: 400 });
  if (!(MY_STATES as readonly string[]).includes(state)) return Response.json({ error: 'Pick a state' }, { status: 400 });
  try {
    const r = await fetch(FEED, { signal: AbortSignal.timeout(10_000), next: { revalidate: 86400 } });
    if (!r.ok) throw new Error(String(r.status));
    return Response.json({ holidays: parseHolidayFeed(await r.text(), year, state) });
  } catch (e) {
    console.error('holiday feed', e);
    return Response.json({ error: "Couldn't reach Google's holiday calendar. Try again later, or add holidays by hand." }, { status: 502 });
  }
}
