'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { matchSite, fmtDist, type Site } from '@/lib/hr';

type Point = { lat: number; lng: number; acc: number | null };
const KL: [number, number] = [3.14, 101.69];

/**
 * OpenStreetMap with each work site's geofence drawn as a circle, plus an optional check-in point and its GPS
 * accuracy. Leaflet loads only when the map scrolls into view, so a report with many check-ins stays light.
 */
export function SiteMap({ sites, point, hot, onPick, label }: {
  sites: Site[]; point?: Point; hot?: number; onPick?: (lat: number, lng: number) => void; label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<{ L: typeof Leaflet; m: Leaflet.Map; layer: Leaflet.LayerGroup } | null>(null);
  const pick = useRef(onPick);
  const [ready, setReady] = useState(false);
  useEffect(() => { pick.current = onPick; });

  useEffect(() => {
    let dead = false;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const L = await import('leaflet');
      if (dead || !box.current) return;
      const m = L.map(box.current, { scrollWheelZoom: false });
      // OSM requires a Referer, which the site-wide same-origin policy would strip
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; OpenStreetMap contributors', referrerPolicy: 'strict-origin-when-cross-origin',
      }).addTo(m);
      m.on('click', ev => pick.current?.(+ev.latlng.lat.toFixed(6), +ev.latlng.lng.toFixed(6)));
      map.current = { L, m, layer: L.layerGroup().addTo(m) };
      setReady(true);
    }, { rootMargin: '300px' });
    io.observe(box.current!);
    return () => { dead = true; io.disconnect(); map.current?.m.remove(); map.current = null; };
  }, []);

  const key = JSON.stringify([sites, point, hot]); // redraw (and re-fit) only when the content changes
  useEffect(() => {
    const c = map.current;
    if (!c) return;
    const { L, m, layer } = c;
    layer.clearLayers();
    const focus = point ? matchSite(point.lat, point.lng, sites)?.name : undefined;
    let bounds: Leaflet.LatLngBounds | undefined;
    const fit = (b: Leaflet.LatLngBounds) => { bounds = bounds ? bounds.extend(b) : b; };
    sites.forEach((s, i) => {
      const on = i === hot;
      L.circle([s.lat, s.lng], { radius: s.radius, color: on ? '#d7282f' : '#2e7d32', weight: on ? 3 : 2, fillOpacity: 0.12 })
        .bindTooltip(`${s.name} · ${fmtDist(s.radius)} radius`).addTo(layer);
      // check-in: frame the point and its nearest site; site editor: the selected site, else all of them
      if (point ? s.name === focus : hot == null || on) fit(L.latLng(s.lat, s.lng).toBounds(s.radius * 2));
    });
    if (point) {
      const at = L.latLng(point.lat, point.lng);
      if (point.acc) L.circle(at, { radius: point.acc, color: '#1565c0', weight: 1, dashArray: '4 4', fillOpacity: 0.08, interactive: false }).addTo(layer);
      L.circleMarker(at, { radius: 7, color: '#fff', weight: 2, fillColor: '#1565c0', fillOpacity: 1 })
        .bindTooltip(point.acc ? `Check-in · ±${fmtDist(point.acc)}` : 'Check-in').addTo(layer);
      fit(at.toBounds(Math.max((point.acc ?? 0) * 2, 120)));
    }
    if (bounds) m.fitBounds(bounds, { padding: [16, 16], maxZoom: 18 });
    else m.setView(KL, 10);
  }, [ready, key]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="map leaflet-box" role="region" aria-label={label} />;
}
