import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { TransactionsReport } from '@/components/admin/TransactionsReport';

export const metadata: Metadata = { title: 'Attendance Transactions' };

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ month?: string; emp?: string; dept?: string }> }) {
  await pageUser('admin');
  const { month, emp, dept } = await searchParams;
  return <TransactionsReport month={month} emp={emp} dept={dept} />;
}
