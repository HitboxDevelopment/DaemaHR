'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { LeavePanel } from './LeavePanel';
import { Shell } from '../Shell';
import { Dashboard } from './Dashboard';
import { Employees } from './Employees';
import { ImportPanel } from './ImportPanel';
import { ExportPanel } from './ExportPanel';
import { SettingsPanel } from './SettingsPanel';
import { SearchBox } from './SearchBox';

export const TABS = [
  { key: 'dash', label: 'Dashboard', title: 'Dashboard' },
  { key: 'emps', label: 'Employees', title: 'Employees' },
  { key: 'leave', label: 'Leave', title: 'Leave' },
  { key: 'imp', label: 'Import', title: 'Import Employees' },
  { key: 'exp', label: 'Export', title: 'Export Attendance' },
  { key: 'set', label: 'Settings', title: 'Settings' },
];

export function AdminApp({ initialTab }: { initialTab?: string }) {
  const [tab, setTab] = useState(TABS.some(t => t.key === initialTab) ? initialTab! : 'dash');
  const [waiting, setWaiting] = useState(0); // pending leave, shown on the tab so HR notices
  useEffect(() => { api<unknown[]>('/api/admin/leave').then(r => setWaiting(r.length)).catch(() => {}); }, []);
  const tabs = TABS.map(t => t.key === 'leave' && waiting ? { ...t, label: `Leave (${waiting})` } : t);
  return (
    <Shell who="HR Admin" sub="daema.hr.hitbox.my" tabs={tabs} active={tab} onTab={setTab} right={<SearchBox />}>
      <section className="hero"><div className="wrap">
        <h1>{TABS.find(t => t.key === tab)!.title}</h1>
      </div></section>
      <main className="wrap">
        {tab === 'dash' && <Dashboard />}
        {tab === 'emps' && <Employees />}
        {tab === 'leave' && <LeavePanel onCount={setWaiting} />}
        {tab === 'imp' && <ImportPanel />}
        {tab === 'exp' && <ExportPanel />}
        {tab === 'set' && <SettingsPanel />}
      </main>
    </Shell>
  );
}
