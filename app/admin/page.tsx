import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { AdminApp } from '@/components/admin/AdminApp';

export const metadata: Metadata = { title: 'Admin' };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await pageUser('admin');
  return <AdminApp initialTab={(await searchParams).tab} />;
}
