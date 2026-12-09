'use client';
import { useEffect, useState } from 'react';
import type { LeaveType } from '@/lib/hr';

/** Leave types staff can apply for and how many days each gets per year (0 = no limit). */
export function LeaveTypesCard({ types, save, busy, note }: { types?: LeaveType[]; save: (t: LeaveType[]) => void; busy: boolean; note: React.ReactNode }) {
  const [t, setT] = useState<LeaveType[] | null>(null);
  useEffect(() => { if (types) setT(types); }, [types]);
  if (!t) return <div className="card full"><h3>Leave types</h3><p className="muted small">Loading…</p></div>;
  const set = (i: number, x: Partial<LeaveType>) => setT(t.map((y, j) => j === i ? { ...y, ...x } : y));
  return (
    <div className="card full">
      <h3>Leave types</h3>
      <p className="muted small">What staff can apply for, and days per year for each (0 = no limit). Codes appear in the Remark
        column of the Attendance Transactions report. The Employment Act sets minimums by years of service, for example
        8–16 days annual and 14–22 days sick leave; set what your company gives.</p>
      <div className="table"><table>
        <thead><tr><th>Code</th><th>Name</th><th>Days / year</th><th>Ask for document</th><th /></tr></thead>
        <tbody>{t.map((x, i) => (
          <tr key={i}>
            <td><input aria-label="Code" value={x.code} maxLength={4} style={{ width: 64, textTransform: 'uppercase' }} onChange={e => set(i, { code: e.target.value.toUpperCase() })} /></td>
            <td><input aria-label="Name" value={x.name} maxLength={40} onChange={e => set(i, { name: e.target.value })} /></td>
            <td><input aria-label="Days per year" type="number" min={0} max={365} inputMode="numeric" style={{ width: 80 }} value={x.days} onChange={e => set(i, { days: Number(e.target.value) })} /></td>
            <td><input aria-label="Ask for a document" type="checkbox" checked={x.doc} style={{ width: 18, minHeight: 18 }} onChange={e => set(i, { doc: e.target.checked })} /></td>
            <td><button type="button" className="btn ghost sm" onClick={() => setT(t.filter((_, j) => j !== i))}>Remove</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn ghost" onClick={() => setT([...t, { code: '', name: '', days: 0, doc: false }])}>+ Add type</button>
        <button type="button" className="btn" disabled={busy} onClick={() => save(t)}>Save</button>
      </div>
      {note}
    </div>
  );
}
