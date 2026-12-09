'use client';
import { useEffect, useId, useState } from 'react';
import { api } from '@/lib/client';
import type { Hit } from '@/app/api/admin/search/route';

const KIND = { employee: 'Employee', checkin: 'Check-in', month: 'Report', leave: 'Leave' };

/** Admin search: employees, check-in IDs, dates, months, IPs and devices, as you type. */
export function SearchBox() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [sel, setSel] = useState(0);
  const list = useId();

  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    let live = true;
    const t = setTimeout(() => api<Hit[]>('/api/admin/search?q=' + encodeURIComponent(q.trim()))
      .then(h => { if (live) { setHits(h); setSel(0); } }).catch(() => live && setHits([])), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  const key = (e: React.KeyboardEvent) => {
    if (!hits?.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => (s + 1) % hits.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => (s - 1 + hits.length) % hits.length); }
    if (e.key === 'Enter') location.href = hits[sel].href;
    if (e.key === 'Escape') setQ('');
  };

  return (
    <div className="search no-print" role="search">
      <input type="search" aria-label="Search" placeholder="Search name, staff ID, CHK-000123, 2026-11-03, IP…" value={q}
        onChange={e => setQ(e.target.value)} onKeyDown={key} role="combobox" aria-expanded={!!hits} aria-controls={list}
        aria-activedescendant={hits?.length ? `${list}-${sel}` : undefined} autoComplete="off" />
      {hits && (
        <ul id={list} role="listbox" className="search-hits">
          {hits.map((h, i) => (
            <li key={h.href + i} id={`${list}-${i}`} role="option" aria-selected={i === sel} className={i === sel ? 'on' : ''}>
              <a href={h.href} onMouseEnter={() => setSel(i)}><span className="pill">{KIND[h.kind]}</span> <b>{h.title}</b><br />
                <span className="muted small">{h.sub}</span></a>
            </li>
          ))}
          {!hits.length && <li className="muted small" style={{ padding: 10 }}>Nothing found for “{q.trim()}”</li>}
        </ul>
      )}
    </div>
  );
}
