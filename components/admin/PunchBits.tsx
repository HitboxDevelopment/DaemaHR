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

/** OpenStreetMap embed (free, no API key) centred on the punch; zoom follows GPS accuracy. */
export function MapEmbed({ lat, lng, acc }: { lat: number; lng: number; acc: number | null }) {
  const d = Math.min(Math.max(((acc ?? 50) * 2) / 111000, 0.002), 0.3); // degrees of margin around the point
  const bbox = [lng - d, lat - d, lng + d, lat + d].map(n => n.toFixed(5)).join(',');
  return (
    <iframe className="map" loading="lazy" title={`Map at ${lat.toFixed(5)}, ${lng.toFixed(5)}`} referrerPolicy="no-referrer"
      src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`} />
  );
}
