'use client';
import { useState } from 'react';
import { api, csvHref } from '@/lib/client';

type Cred = { emp_no: string; name: string; password: string };

const TEMPLATE = 'data:text/csv;charset=utf-8,' + encodeURIComponent('emp_no,name,department,password\nD0001,Ahmad bin Ali,Sales,\nD0002,Tan Mei Ling,Service,changeme123\n');

export function ImportPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<{ ok: boolean; text: string; errors?: string[]; credentials?: Cred[] } | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload() {
    if (!file) return setRes({ ok: false, text: 'Choose a CSV file first' });
    setBusy(true);
    try {
      const r = await api<{ created: number; updated: number; errors: string[]; credentials: Cred[] }>('/api/admin/import',
        { method: 'POST', body: await file.text(), headers: { 'Content-Type': 'text/csv' } });
      setRes({ ok: true, text: `Imported: ${r.created} added, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} skipped` : ''}.`, errors: r.errors, credentials: r.credentials });
    } catch (e) { setRes({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  return (
    <section className="grid two">
      <div className="card">
        <h3>Import employees from CSV</h3>
        <p className="muted small">Columns: <b>emp_no</b>, <b>name</b>, department, password. Existing employee numbers are updated; new ones are added.
          New employees without a password get a random one, which you can download once after the import.</p>
        <div className="field"><input type="file" accept=".csv,text/csv" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="row">
          <button className="btn" onClick={upload} disabled={busy}>{busy ? 'Importing…' : 'Import'}</button>
          <a className="btn ghost" href={TEMPLATE} download="daema-employees-template.csv">Download template</a>
        </div>
        {res && <div className={`msg show ${res.ok ? 'ok' : 'err'}`}>{res.text}</div>}
        {!!res?.credentials?.length && (
          <div className="msg show ok">
            <b>{res.credentials.length} new password{res.credentials.length > 1 ? 's' : ''} generated.</b> Download them now — they are not stored and can't be shown again.{' '}
            <a className="btn sm" href={csvHref([['Employee No', 'Name', 'Password'], ...res.credentials.map(c => [c.emp_no, c.name, c.password])])}
              download="daema-new-passwords.csv">Download passwords</a>
          </div>
        )}
        {!!res?.errors?.length && <ul className="small muted">{res.errors.map(e => <li key={e}>{e}</li>)}</ul>}
      </div>
      <div className="card"><h3>Tip</h3>
        <p className="small muted">Export from Excel with <i>File → Save As → CSV UTF-8</i>. Re-importing the same file is safe: it only updates
          names and departments, and passwords only where the password column is filled in.</p></div>
    </section>
  );
}
