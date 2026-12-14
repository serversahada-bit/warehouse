'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { PageHeader, Field } from '@/components/ui';
import { useUser } from '@/components/UserContext';
import { api, alertErr, toastOk } from '@/lib/client';
import { ROLE_LABEL } from '@/lib/access';

export default function ProfilPage() {
  const user = useUser();
  const [lama, setLama] = useState('');
  const [baru, setBaru] = useState('');
  const [ulang, setUlang] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (baru !== ulang) {
      alertErr(new Error('Konfirmasi password tidak sama.'));
      return;
    }
    setSaving(true);
    try {
      toastOk((await api('/api/auth/password', { method: 'POST', json: { lama, baru } })).message);
      setLama(''); setBaru(''); setUlang('');
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl">
      <PageHeader eyebrow="Akun" title="Profil Saya" />
      <div className="panel p-6 flex items-center gap-4">
        <div className="sidebar__avatar" style={{ width: 56, height: 56, fontSize: 20 }}>{user.name.charAt(0).toUpperCase()}</div>
        <div>
          <p className="m-0 text-lg font-extrabold">{user.name}</p>
          <p className="m-0 text-sm text-[var(--text-soft)]">@{user.username} · {ROLE_LABEL[user.role]}</p>
        </div>
      </div>
      <form className="panel p-6 mt-5 grid gap-4" onSubmit={submit}>
        <h2 className="m-0 text-base font-extrabold flex items-center gap-2"><KeyRound size={18} /> Ganti Password</h2>
        <Field label="Password lama"><input type="password" className="form-input" value={lama} onChange={(e) => setLama(e.target.value)} /></Field>
        <Field label="Password baru"><input type="password" className="form-input" value={baru} onChange={(e) => setBaru(e.target.value)} /></Field>
        <Field label="Ulangi password baru"><input type="password" className="form-input" value={ulang} onChange={(e) => setUlang(e.target.value)} /></Field>
        <div><button className="btn btn--primary" disabled={saving || !lama || !baru}>{saving ? 'Menyimpan...' : 'Simpan Password'}</button></div>
      </form>
    </div>
  );
}
