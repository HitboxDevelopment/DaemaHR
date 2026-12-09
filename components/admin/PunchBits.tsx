import { fmtDist, type Flag, type SiteMatch } from '@/lib/hr';

/** "At HQ" / "Off-site · 2.3 km from HQ". Nothing when no work sites are set up. */
export function SitePill({ site }: { site: SiteMatch | null }) {
  if (!site) return null;
  return site.inside
    ? <span className="pill in" title={`${fmtDist(site.distance)} from the centre of ${site.name}`}>At {site.name}</span>
    : <span className="pill warn">Off-site · {fmtDist(site.distance)} from {site.name}</span>;
}

/** Compact "⚠ 2" badge with the reasons in a tooltip, for tables. */
export function FlagBadge({ flags }: { flags: Flag[] }) {
  if (!flags.length) return null;
  return <span className="pill warn" title={flags.map(f => f.text).join('\n')} aria-label={`Possible data issues: ${flags.map(f => f.text).join('; ')}`}>⚠ {flags.length}</span>;
}

/** Full list of reasons, for the detailed report. */
export function FlagList({ flags }: { flags: Flag[] }) {
  if (!flags.length) return null;
  return <ul className="flags">{flags.map(f => <li key={f.code + f.text}>⚠ {f.text}</li>)}</ul>;
}
