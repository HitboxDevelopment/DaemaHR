'use client';
import { useState } from 'react';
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
  { key: 'imp', label: 'Import', title: 'Import Employees' },
  { key: 'exp', label: 'Export', title: 'Export Attendance' },
  { key: 'set', label: 'Settings', title: 'Settings' },
];

export function AdminApp({ initialTab }: { initialTab?: string }) {
  const [tab, setTab] = useState(TABS.some(t => t.key === initialTab) ? initialTab! : 'dash');
  return (
    <Shell who="HR Admin" sub="daema.hr.hitbox.my" tabs={TABS} active={tab} onTab={setTab}>
      <section className="hero"><div className="wrap">
        <h1>{TABS.find(t => t.key === tab)!.title}</h1>
        <SearchBox />
      </div></section>
      <main className="wrap">
        {tab === 'dash' && <Dashboard />}
        {tab === 'emps' && <Employees />}
        {tab === 'imp' && <ImportPanel />}
        {tab === 'exp' && <ExportPanel />}
        {tab === 'set' && <SettingsPanel />}
      </main>
    </Shell>
  );
}
