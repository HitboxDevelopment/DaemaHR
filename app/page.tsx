import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { LoginForm } from '@/components/LoginForm';

export default async function Login() {
  const u = await currentUser();
  if (u) redirect(u.role === 'admin' ? '/admin' : '/app');
  return (
    <div className="login">
      <div className="bar"><div className="wrap"><span style={{ color: '#fff', padding: '10px 0', fontSize: '.85rem' }}>Human Resources Portal</span></div></div>
      <main className="hero" style={{ border: 0 }}><LoginForm /></main>
      <footer>DAEWOO ELECTRONICS SALES &amp; SERVICES (M) SDN BHD · <a href="/privacy">Privacy notice</a></footer>
    </div>
  );
}
