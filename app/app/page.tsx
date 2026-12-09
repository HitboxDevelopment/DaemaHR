import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { Attendance } from '@/components/Attendance';
import { LeaveApp } from '@/components/LeaveApp';

export const metadata: Metadata = { title: 'Attendance' };

export default async function EmployeePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await pageUser('employee');
  return (await searchParams).tab === 'leave' ? <LeaveApp user={u} /> : <Attendance user={u} />;
}
