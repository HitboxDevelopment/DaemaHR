import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { Attendance } from '@/components/Attendance';

export const metadata: Metadata = { title: 'Attendance' };

export default async function EmployeePage() {
  const u = await pageUser('employee');
  return <Attendance user={u} />;
}
