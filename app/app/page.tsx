import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { Attendance } from '@/components/Attendance';
import { LeaveApp } from '@/components/LeaveApp';
import { AccountApp } from '@/components/AccountApp';

export const metadata: Metadata = { title: 'Attendance' };

export default async function EmployeePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await pageUser('employee');
  const tab = (await searchParams).tab;
  // a password HR set (new, imported or reset) must be replaced before anything else; the APIs refuse too
  if (u.must_change_pw || tab === 'account') return <AccountApp user={u} forced={u.must_change_pw} />;
  return tab === 'leave' ? <LeaveApp user={u} /> : <Attendance user={u} />;
}
