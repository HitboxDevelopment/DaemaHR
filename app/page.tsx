import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { LoginForm } from '@/components/LoginForm';

export default async function Login() {
  const u = await currentUser();
  if (u) redirect(u.role === 'admin' ? '/admin' : '/app');
  return (
    <div className="login">
      <div className="bar"><div className="wrap"><span style={{ color: '#fff', padding: '10px 0', fontSize: '.85rem' }}>Human Resources Portal</span></div></div>
      <main className="hero" style={{ border: 0 }}>
        <LoginForm />
        {process.env.DEMO === '1' && (
          <div className="card demo-logins">
            <b>Demo sign-in</b>
            <p className="small" style={{ margin: '6px 0 0' }}>HR admin: <code>admin</code> / <code>demo-admin-pw</code><br />
              Staff: <code>000101</code> to <code>000113</code> / <code>demo1234</code><br />
              Field staff with checkpoints: <code>000102</code>, <code>000110</code><br />
              First sign-in (sets own password): <code>000113</code></p>
          </div>
        )}
      </main>
      <footer>DAEWOO ELECTRONICS SALES &amp; SERVICES (M) SDN BHD · <a href="/privacy">Privacy notice</a> · Developed by <a href="https://github.com/HitboxDevelopment" target="_blank" rel="noopener noreferrer">HitboxDevelopment</a></footer>
    </div>
  );
}
