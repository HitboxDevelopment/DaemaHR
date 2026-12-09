import type { Metadata } from 'next';
import { pageUser } from '@/lib/auth';
import { EmployeeForm } from '@/components/admin/EmployeeForm';

export const metadata: Metadata = { title: 'Add employee' };

export default async function NewEmployeePage() {
  await pageUser('admin');
  return <EmployeeForm />;
}
