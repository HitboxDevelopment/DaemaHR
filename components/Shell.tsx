'use client';
import Image from 'next/image';
import { signOut } from '@/lib/client';

type Tab = { key: string; label: string };

/** DAEMA chrome: white logo header + red nav bar with orange edges, like daema.com.my. */
export function Shell({ who, sub, tabs, active, onTab, right, children }: {
  who: string; sub?: string; tabs: Tab[]; active: string; onTab?: (k: string) => void; right?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <>
      <header className="top"><div className="wrap">
        <Image src="/logo.png" alt="DAEMA" width={319} height={55} priority style={{ height: 28, width: 'auto' }} />
        <div className="who"><b>{who}</b>{sub}
          <button type="button" className="signout" onClick={signOut}>Sign out</button></div>
      </div></header>
      <nav className="bar" aria-label="Main"><div className="wrap">
        <div className="tabs">{tabs.map(t => (
          <button key={t.key} className={t.key === active ? 'on' : ''} aria-current={t.key === active ? 'page' : undefined}
            onClick={() => onTab?.(t.key)}>{t.label}</button>
        ))}</div>
        {right}
      </div></nav>
      {children}
      <footer className="no-print">DAEWOO ELECTRONICS SALES &amp; SERVICES (M) SDN BHD · Developed by{' '}
        <a href="https://github.com/HitboxDevelopment" target="_blank" rel="noopener noreferrer">HitboxDevelopment</a></footer>
    </>
  );
}
