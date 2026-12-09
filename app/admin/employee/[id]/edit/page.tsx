import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { EmployeeForm } from '@/components/admin/EmployeeForm';

export const metadata: Metadata = { title: 'Edit employee' };

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  await pageUser('admin');
  return <EmployeeForm id={(await params).id} />;
}
