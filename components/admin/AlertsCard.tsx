'use client';
import type { Alert } from '@/app/api/admin/alerts/route';

const ICON = { action: '✋', warn: '⚠️', info: 'ℹ️' };

/** "Needs attention" on the dashboard: approvals first, then problems, then FYIs. */
export function AlertsCard({ alerts }: { alerts: Alert[] | null }) {
  return (
    <div className="card alerts">
      <h3>Needs attention {!!alerts?.length && <span className="pill warn">{alerts.length}</span>}</h3>
      {!alerts ? <p className="muted small">Loading…</p> : !alerts.length ? <p className="muted">All clear. Nothing needs you right now.</p> : (
        <ul>{alerts.map(a => (
          <li key={a.key} className={a.level}>
            <a href={a.href}><span aria-hidden="true">{ICON[a.level]}</span>
              <span><b>{a.title}</b><br /><span className="muted small">{a.detail}</span></span>
              <span className="go" aria-hidden="true">›</span></a>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
