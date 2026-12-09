import type { Metadata } from 'next';
import Image from 'next/image';
import { connection } from 'next/server';
import { getRetentionDays, getAttendanceDays } from '@/lib/db';
import { NOTICE_VERSION } from '@/lib/hr';

export const metadata: Metadata = { title: 'Privacy Notice · Notis Privasi' };

import { COMPANY } from '@/lib/hr';
// Contact for privacy questions and requests (PDPA s.7). Empty = "your HR department".
const CONTACT_EMAIL = 'admin@daema.com.my';

type Section = { h: string; p?: string[]; ul?: string[] };

function english(photos: string, records: string, contact: string): Section[] {
  return [
    { h: '1. Who we are', p: [`${COMPANY} ("DAEMA", "we") runs this HR portal and is responsible for your personal data in it under Malaysia's Personal Data Protection Act 2010 (PDPA).`] },
    { h: '2. What we collect', ul: [
      'Account details: employee number, name, department and a scrambled (hashed) form of your password. We never store the password itself.',
      'Attendance: the date and time of each check-in and check-out.',
      'A selfie taken with your phone\'s front camera at each check-in and check-out, stamped with your name and the time.',
      'Your location at each check-in and check-out: GPS coordinates, how accurate they are and how old the reading was.',
      'Device details: your browser type (for example "iPhone · Safari"), your network IP address, and a random ID stored on your phone so we can tell if one phone is used to check in several people.',
      'Security records: a sign-in cookie, and failed sign-in attempts (employee number and IP address) to block password guessing.',
      'Leave: the leave you apply for, its dates and reason, HR\'s decision, and any photo of a medical certificate (MC) or other document you choose to attach. An MC can show health information, so attach only what HR needs.',
    ] },
    { h: '3. When we collect it', p: [
      'Only while you use this portal. While the Attendance page is open, the app reads your location and shows the camera so check-in is instant, but a photo and location are saved only when you tap Check In or Check Out.',
      'The app does not track you in the background, after you close the page, or outside the times you check in and out.',
      'We do not use facial recognition. Selfies are only looked at by people.',
    ] },
    { h: '4. Why we use it', ul: [
      'To record your attendance and working hours, for payroll and the employment records the law requires us to keep.',
      'To confirm that the person checking in is you and that you are at work: the selfie, location and work-site checks.',
      'To spot check-ins that may be wrong, for example a location from a computer instead of a phone, weak GPS or a phone shared between people. These are flagged for HR to look at, never acted on automatically.',
      'To handle your leave applications and keep leave balances.',
      'To keep the portal secure.',
    ] },
    { h: '5. Do you have to give it?', p: [
      'The selfie and location are needed to check in with this portal. You can refuse camera or location access, but then you cannot check in here. If you cannot or do not want to use them, talk to HR about another way to record your attendance.',
    ] },
    { h: '6. Who can see it', ul: [
      'HR administrators at DAEMA. Other employees cannot see your records, and you can only see your own.',
      'Our service providers, who store and process the data only for us: Supabase (database and photo storage, in Singapore) and Vercel (website hosting, in Singapore).',
      'When HR views a check-in on a map, the map is loaded from OpenStreetMap (OpenStreetMap Foundation, United Kingdom), which receives that check-in\'s coordinates to draw it.',
      'Authorities, where the law requires it.',
    ], p: ['We do not sell your data or use it for advertising.'] },
    { h: '7. Data outside Malaysia', p: ['Your data is stored in Singapore, which has a personal data law similar to the PDPA. Map views send coordinates to the United Kingdom as described above.'] },
    { h: '8. How long we keep it', ul: [
      `Selfies: ${photos}, then deleted automatically.`,
      `Attendance and leave records, including attached documents: ${records}. HR sets this period to cover the employment and payroll records the law requires us to keep.`,
      'Sign-in cookies: 30 days. Failed sign-in records: 1 day.',
    ] },
    { h: '9. How we protect it', p: ['Data is encrypted in transit. Selfies are kept in private storage and shown only to HR through links that expire after one hour. Passwords are hashed. Only HR administrators can open the admin area. If a data breach is likely to cause you significant harm, we will tell the Personal Data Protection Commissioner and you, as the law requires.'] },
    { h: '10. Your rights', ul: [
      'See the personal data we hold about you, and get a copy.',
      'Ask us to correct data that is wrong or out of date.',
      'Ask us to stop or limit using your data, or to send it to another organisation where the law allows.',
      'Ask questions or complain. Contact us first; you can also complain to the Personal Data Protection Commissioner (Jabatan Perlindungan Data Peribadi, pdp.gov.my).',
    ], p: [`To use any of these rights, contact ${contact}. There is no charge.`] },
    { h: '11. Changes', p: ['If we change this notice in an important way, you will be shown it again before your next check-in.'] },
  ];
}

function malay(photos: string, records: string, contact: string): Section[] {
  return [
    { h: '1. Siapa kami', p: [`${COMPANY} ("DAEMA", "kami") mengendalikan portal HR ini dan bertanggungjawab ke atas data peribadi anda di dalamnya di bawah Akta Perlindungan Data Peribadi 2010 (PDPA).`] },
    { h: '2. Data yang kami kumpul', ul: [
      'Butiran akaun: nombor pekerja, nama, jabatan dan bentuk kata laluan anda yang telah disulitkan (hash). Kami tidak pernah menyimpan kata laluan itu sendiri.',
      'Kehadiran: tarikh dan masa setiap daftar masuk dan daftar keluar.',
      'Swafoto yang diambil dengan kamera hadapan telefon anda pada setiap daftar masuk dan daftar keluar, dicop dengan nama anda dan masa.',
      'Lokasi anda pada setiap daftar masuk dan daftar keluar: koordinat GPS, ketepatannya dan usia bacaan tersebut.',
      'Butiran peranti: jenis pelayar anda (contohnya "iPhone · Safari"), alamat IP rangkaian anda, dan ID rawak yang disimpan di telefon anda supaya kami tahu jika satu telefon digunakan untuk mendaftar masuk beberapa orang.',
      'Rekod keselamatan: kuki log masuk, dan cubaan log masuk yang gagal (nombor pekerja dan alamat IP) untuk menyekat tekaan kata laluan.',
      'Cuti: cuti yang anda mohon, tarikh dan sebabnya, keputusan HR, dan sebarang foto sijil cuti sakit (MC) atau dokumen lain yang anda pilih untuk lampirkan. MC boleh menunjukkan maklumat kesihatan, jadi lampirkan hanya apa yang HR perlukan.',
    ] },
    { h: '3. Bila kami mengumpulnya', p: [
      'Hanya semasa anda menggunakan portal ini. Semasa halaman Kehadiran dibuka, aplikasi membaca lokasi anda dan memaparkan kamera supaya daftar masuk berlaku serta-merta, tetapi foto dan lokasi hanya disimpan apabila anda menekan Daftar Masuk atau Daftar Keluar.',
      'Aplikasi ini tidak menjejak anda di latar belakang, selepas anda menutup halaman, atau di luar waktu anda mendaftar masuk dan keluar.',
      'Kami tidak menggunakan pengecaman wajah. Swafoto hanya dilihat oleh manusia.',
    ] },
    { h: '4. Mengapa kami menggunakannya', ul: [
      'Untuk merekod kehadiran dan waktu bekerja anda, bagi tujuan gaji dan rekod pekerjaan yang dikehendaki oleh undang-undang.',
      'Untuk mengesahkan bahawa orang yang mendaftar masuk ialah anda dan anda berada di tempat kerja: swafoto, lokasi dan semakan tapak kerja.',
      'Untuk mengesan daftar masuk yang mungkin tidak tepat, contohnya lokasi daripada komputer dan bukan telefon, GPS yang lemah atau telefon yang dikongsi. Ini ditanda untuk disemak oleh HR, tidak sekali-kali diambil tindakan secara automatik.',
      'Untuk mengurus permohonan cuti anda dan menyimpan baki cuti.',
      'Untuk memastikan portal ini selamat.',
    ] },
    { h: '5. Adakah anda wajib memberikannya?', p: [
      'Swafoto dan lokasi diperlukan untuk mendaftar masuk melalui portal ini. Anda boleh menolak akses kamera atau lokasi, tetapi anda tidak akan dapat mendaftar masuk di sini. Jika anda tidak boleh atau tidak mahu menggunakannya, berbincang dengan HR tentang cara lain untuk merekod kehadiran anda.',
    ] },
    { h: '6. Siapa yang boleh melihatnya', ul: [
      'Pentadbir HR di DAEMA. Pekerja lain tidak boleh melihat rekod anda, dan anda hanya boleh melihat rekod anda sendiri.',
      'Penyedia perkhidmatan kami, yang menyimpan dan memproses data hanya untuk kami: Supabase (pangkalan data dan storan foto, di Singapura) dan Vercel (pengehosan laman web, di Singapura).',
      'Apabila HR melihat daftar masuk pada peta, peta dimuatkan daripada OpenStreetMap (OpenStreetMap Foundation, United Kingdom), yang menerima koordinat daftar masuk tersebut untuk melukisnya.',
      'Pihak berkuasa, jika dikehendaki oleh undang-undang.',
    ], p: ['Kami tidak menjual data anda atau menggunakannya untuk pengiklanan.'] },
    { h: '7. Data di luar Malaysia', p: ['Data anda disimpan di Singapura, yang mempunyai undang-undang data peribadi yang serupa dengan PDPA. Paparan peta menghantar koordinat ke United Kingdom seperti yang diterangkan di atas.'] },
    { h: '8. Berapa lama kami menyimpannya', ul: [
      `Swafoto: ${photos}, kemudian dipadam secara automatik.`,
      `Rekod kehadiran dan cuti, termasuk dokumen yang dilampirkan: ${records}. HR menetapkan tempoh ini untuk merangkumi rekod pekerjaan dan gaji yang dikehendaki oleh undang-undang.`,
      'Kuki log masuk: 30 hari. Rekod log masuk gagal: 1 hari.',
    ] },
    { h: '9. Bagaimana kami melindunginya', p: ['Data disulitkan semasa dihantar. Swafoto disimpan dalam storan peribadi dan hanya ditunjukkan kepada HR melalui pautan yang tamat tempoh selepas satu jam. Kata laluan disimpan dalam bentuk hash. Hanya pentadbir HR boleh membuka bahagian pentadbir. Jika pelanggaran data berkemungkinan menyebabkan kemudaratan yang ketara kepada anda, kami akan memaklumkan Pesuruhjaya Perlindungan Data Peribadi dan anda, seperti yang dikehendaki oleh undang-undang.'] },
    { h: '10. Hak anda', ul: [
      'Melihat data peribadi yang kami simpan tentang anda, dan mendapatkan salinannya.',
      'Meminta kami membetulkan data yang salah atau tidak terkini.',
      'Meminta kami berhenti atau mengehadkan penggunaan data anda, atau menghantarnya kepada organisasi lain jika dibenarkan oleh undang-undang.',
      'Bertanya atau membuat aduan. Hubungi kami dahulu; anda juga boleh membuat aduan kepada Pesuruhjaya Perlindungan Data Peribadi (Jabatan Perlindungan Data Peribadi, pdp.gov.my).',
    ], p: [`Untuk menggunakan mana-mana hak ini, hubungi ${contact}. Tiada caj dikenakan.`] },
    { h: '11. Perubahan', p: ['Jika kami mengubah notis ini dengan ketara, anda akan ditunjukkan notis ini sekali lagi sebelum daftar masuk anda yang seterusnya.'] },
  ];
}

const Sections = ({ items }: { items: Section[] }) => items.map(s => (
  <section key={s.h} style={{ marginTop: 18 }}>
    <h3>{s.h}</h3>
    {s.ul && <ul>{s.ul.map(t => <li key={t}>{t}</li>)}</ul>}
    {s.p?.map(t => <p key={t}>{t}</p>)}
  </section>
));

export default async function Privacy() {
  await connection(); // the photo retention period is read live from settings
  const [photoDays, recordDays] = await Promise.all([getRetentionDays(), getAttendanceDays()]).catch(() => [null, null]);
  const period = (days: number | null, forever: [string, string]) => days == null ? ['for the period set by HR', 'untuk tempoh yang ditetapkan oleh HR']
    : days === 0 ? forever : [`${days} days`, `${days} hari`];
  const [en, ms] = period(photoDays, ['until HR deletes them', 'sehingga dipadam oleh HR']);
  const [enRec, msRec] = period(recordDays, ['kept until HR deletes them', 'disimpan sehingga dipadam oleh HR']);
  const mail = CONTACT_EMAIL && <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <div className="doc">
      <header className="top"><div className="wrap">
        <a href="/"><Image src="/logo.png" alt="DAEMA" width={319} height={55} priority style={{ height: 28, width: 'auto' }} /></a>
      </div></header>
      <section className="hero"><div className="wrap">
        <h1>Privacy Notice</h1>
        <p>Notis Privasi · Effective / Berkuat kuasa {NOTICE_VERSION}</p>
      </div></section>
      <main className="wrap">
        <p className="small"><a href="#en">English</a> · <a href="#ms">Bahasa Malaysia</a></p>
        <article id="en" className="card" lang="en">
          <h2>Privacy Notice for the DAEMA HR portal</h2>
          <Sections items={english(en, enRec, CONTACT_EMAIL ? CONTACT_EMAIL : 'your HR department')} />
          {mail && <p>Email: {mail}</p>}
        </article>
        <article id="ms" className="card" lang="ms" style={{ marginTop: 18 }}>
          <h2>Notis Privasi untuk portal HR DAEMA</h2>
          <Sections items={malay(ms, msRec, CONTACT_EMAIL ? CONTACT_EMAIL : 'jabatan HR anda')} />
          {mail && <p>E-mel: {mail}</p>}
          <p className="small muted">Jika terdapat sebarang percanggahan antara versi Bahasa Malaysia dan Bahasa Inggeris, versi Bahasa Inggeris akan diguna pakai.</p>
        </article>
      </main>
      <footer>DAEWOO ELECTRONICS SALES &amp; SERVICES (M) SDN BHD · Developed by <a href="https://github.com/HitboxDevelopment" target="_blank" rel="noopener noreferrer">HitboxDevelopment</a></footer>
    </div>
  );
}
