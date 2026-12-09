import type { Metadata, Viewport } from 'next';
import { Open_Sans } from 'next/font/google';
import './globals.css';

const openSans = Open_Sans({ subsets: ['latin'], weight: ['300', '400', '600'], variable: '--font-open-sans' });

export const metadata: Metadata = {
  title: { default: 'DAEMA HR', template: '%s · DAEMA HR' },
  description: 'Attendance and HR portal for DAEMA employees',
  manifest: '/app.webmanifest',
  icons: { icon: '/icon.png', apple: '/icon.png' },
  appleWebApp: { capable: true, title: 'DAEMA HR', statusBarStyle: 'default' },
  metadataBase: new URL(process.env.APP_URL || 'https://daema.hr.hitbox.my'),
};
export const viewport: Viewport = { themeColor: '#ee2e24', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={openSans.variable}>
      <body>
        {process.env.DEMO === '1' && <div className="demo-strip" role="note">Demo version · sample data only · nothing here is real</div>}
        {children}
      </body>
    </html>
  );
}
