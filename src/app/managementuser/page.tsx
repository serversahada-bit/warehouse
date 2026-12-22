'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { PageHeader, Loading, Modal, Field } from '@/components/ui';
import { useUser } from '@/components/UserContext';
import { api, alertErr, toastOk } from '@/lib/client';
import { AKSI, MENU, ROLE_LABEL, izinBawaan, type Izin, type Role } from '@/lib/access';
import { tglJam } from '@/lib/format';

type U = { id: number; username: string; name: string; role: Role; izin: Izin[]; custom: boolean; aktif: boolean; createdAt: string };
type Log = { id: number; oleh: string; perubahan: string; createdAt: string };

const ROLES: Role[] = ['ADMIN_WH', 'ADMIN_OPS', 'ADMIN_RESI', 'PACKER', 'SUPER_ADMIN'];
const jumlahMenu = (izin: Izin[]) => MENU.filter((m) => izin.includes(m.key)).length;
const jumlahAksi = (izin: Izin[]) => AKSI.filter((a) => izin.includes(a.key)).length;

export default function ManagementUserPage() {
  const me = useUser();
  const [users, setUsers] = useState<U[] | null>(null);
  const [form, setForm] = useState<{ open: boolean; user?: U }>({ open: false });

  const load = useCallback(async () => {
    try {
      setUsers((await api<U[]>('/api/users')).data);
    } catch (err) {
      alertErr(err);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        eyebrow="Super Admin"
        title="Management User"
        desc="Kelola akun dan centang menu & aksi yang boleh dipakai tiap user. Role selain Super Admin hanya label jabatan; aksesnya mengikuti centangan."
        actions={<button className="btn btn--primary" onClick={() => setForm({ open: true })}><Plus size={16} /> Tambah User</button>}
      />
      {!users ? (
        <Loading />
      ) : (
        <div className="panel overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Nama</th><th>Username</th><th>Role</th><th>Akses</th><th>Status</th><th>Dibuat</th><th></th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="font-bold">{u.name}{u.id === me.id && <span className="ml-2 badge badge--purple">Anda</span>}</td>
                  <td className="font-mono">{u.username}</td>
                  <td>{ROLE_LABEL[u.role]}</td>
                  <td className="text-xs">
                    {u.role === 'SUPER_ADMIN' ? <b>Semua akses</b> : <>{jumlahMenu(u.izin)} menu · {jumlahAksi(u.izin)} aksi</>}
                    {u.role !== 'SUPER_ADMIN' && <span className="block text-[var(--text-muted)]">{u.custom ? 'diatur Super Admin' : 'bawaan role'}</span>}
                  </td>
                  <td>{u.aktif ? <span className="badge badge--approved">AKTIF</span> : <span className="badge badge--cancel">NONAKTIF</span>}</td>
                  <td>{tglJam(u.createdAt)}</td>
                  <td><button className="btn btn--secondary btn--sm" onClick={() => setForm({ open: true, user: u })}><Pencil size={13} /> Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <UserForm open={form.open} user={form.user} onClose={() => setForm({ open: false })} onSaved={() => { setForm({ open: false }); void load(); }} />
    </div>
  );
}

function UserForm({ open, user, onClose, onSaved }: { open: boolean; user?: U; onClose: () => void; onSaved: () => void }) {
  const me = useUser();
  const [f, setF] = useState({ username: '', name: '', role: 'ADMIN_OPS' as Role, password: '', aktif: true });
  const [izin, setIzin] = useState<Izin[]>([]);
  const [log, setLog] = useState<Log[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(user ? { username: user.username, name: user.name, role: user.role, password: '', aktif: user.aktif } : { username: '', name: '', role: 'ADMIN_OPS', password: '', aktif: true });
    setIzin(user ? user.izin : izinBawaan('ADMIN_OPS'));
    setLog(null);
    if (user) api<Log[]>(`/api/users/${user.id}`).then((r) => setLog(r.data)).catch(() => setLog([]));
  }, [open, user]);

  const pilihRole = (role: Role) => {
    setF((s) => ({ ...s, role }));
    if (!user) setIzin(izinBawaan(role)); // user baru: centangan awal ikut bawaan role, lalu bisa diubah
  };
  const centang = (k: Izin, on: boolean) => setIzin((s) => (on ? [...s, k] : s.filter((x) => x !== k)));
  const sendiri = user?.id === me.id;
  const superAdmin = f.role === 'SUPER_ADMIN';

  const submit = async () => {
    setSaving(true);
    try {
      const r = user
        ? await api(`/api/users/${user.id}`, { method: 'PATCH', json: { name: f.name, role: f.role, izin, aktif: f.aktif, password: f.password || undefined } })
        : await api('/api/users', { method: 'POST', json: { ...f, izin } });
      toastOk(r.message);
      onSaved();
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      size="lg"
      title={user ? `Edit ${user.name}` : 'Tambah User'}
      onClose={onClose}
      footer={<><button className="btn btn--secondary" onClick={onClose}>Batal</button><button className="btn btn--primary" onClick={submit} disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan'}</button></>}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Username"><input className="form-input" value={f.username} disabled={!!user} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label="Nama"><input className="form-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Role (label jabatan)">
          <select className="form-input" value={f.role} disabled={sendiri} onChange={(e) => pilihRole(e.target.value as Role)}>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </Field>
        <Field label={user ? 'Password baru (kosongkan kalau tidak diganti)' : 'Password'}>
          <input type="password" className="form-input" value={f.password} autoComplete="new-password" onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
      </div>
      {user && !sendiri && (
        <label className="flex items-center gap-2 text-sm mt-1">
          <input type="checkbox" className="accent-purple-700 w-4 h-4" checked={f.aktif} onChange={(e) => setF({ ...f, aktif: e.target.checked })} /> Akun aktif
        </label>
      )}

      {superAdmin ? (
        <p className="m-0 mt-3 rounded-xl bg-[#faf7fd] px-3 py-2 text-sm">Super Admin selalu punya <b>semua menu & aksi</b>, termasuk Management User. Harus selalu ada minimal satu Super Admin aktif.</p>
      ) : (
        <div className="mt-3 grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-sm text-[#3b0764]">Hak akses</b>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => setIzin(izinBawaan(f.role))}>Isi sesuai bawaan {ROLE_LABEL[f.role]}</button>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => setIzin([])}>Kosongkan</button>
          </div>
          <fieldset className="rounded-xl border border-[var(--border)] px-3 py-2">
            <legend className="px-1 text-xs font-bold text-[var(--text-soft)]">Menu yang muncul ({jumlahMenu(izin)})</legend>
            <div className="grid gap-x-4 gap-y-1.5 grid-cols-2 md:grid-cols-3">
              {MENU.map((m) => (
                <label key={m.key} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" className="accent-purple-700 w-4 h-4" checked={izin.includes(m.key)} onChange={(e) => centang(m.key, e.target.checked)} /> {m.label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="rounded-xl border border-[var(--border)] px-3 py-2">
            <legend className="px-1 text-xs font-bold text-[var(--text-soft)]">Aksi khusus ({jumlahAksi(izin)})</legend>
            <div className="grid gap-y-1.5">
              {AKSI.map((a) => (
                <label key={a.key} className="flex items-start gap-2 text-sm cursor-pointer">
                  <input type="checkbox" className="accent-purple-700 w-4 h-4 mt-0.5" checked={izin.includes(a.key)} onChange={(e) => centang(a.key, e.target.checked)} />
                  <span>{a.label}{'ket' in a && <span className="block text-xs text-[var(--text-muted)]">{a.ket}</span>}</span>
                </label>
              ))}
            </div>
            <p className="m-0 mt-2 text-xs text-[var(--text-muted)]">Aksi hanya terpakai kalau menunya juga dicentang. Management User khusus Super Admin.</p>
          </fieldset>
        </div>
      )}

      {user && (
        <div className="mt-4">
          <b className="text-sm text-[#3b0764]">Riwayat perubahan</b>
          {!log ? (
            <p className="m-0 text-xs text-[var(--text-muted)]">Memuat…</p>
          ) : !log.length ? (
            <p className="m-0 text-xs text-[var(--text-muted)]">Belum ada perubahan sejak riwayat dicatat.</p>
          ) : (
            <ul className="m-0 mt-1 p-0 list-none grid gap-1.5 max-h-48 overflow-y-auto">
              {log.map((l) => (
                <li key={l.id} className="text-xs rounded-lg bg-[#faf7fd] px-2 py-1.5">
                  <b>{l.oleh}</b> · {tglJam(l.createdAt)}
                  <span className="block whitespace-pre-line">{l.perubahan}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
