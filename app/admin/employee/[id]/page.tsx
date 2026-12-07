import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { EmployeeReport } from '@/components/admin/EmployeeReport';

export const metadata: Metadata = { title: 'Employee report' };

export default async function EmployeeReportPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }>;
}) {
  await pageUser('admin');
  const [{ id }, { from, to }] = await Promise.all([params, searchParams]);
  return <EmployeeReport id={id} from={from} to={to} />;
}
