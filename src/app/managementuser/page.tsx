'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { PageHeader, Loading, Modal, Field } from '@/components/ui';
import { useUser } from '@/components/UserContext';
import { api, alertErr, toastOk } from '@/lib/client';
import { ROLE_DESC, ROLE_LABEL, type Role } from '@/lib/access';
import { tglJam } from '@/lib/format';

type U = { id: number; username: string; name: string; role: Role; aktif: boolean; createdAt: string };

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
        eyebrow="Administrator"
        title="Management User"
        desc="Kelola akun Leader Warehouse, Admin OPS (requester), Operator Resi, dan Packer. Hak akses mengikuti peran, bukan nama user."
        actions={<button className="btn btn--primary" onClick={() => setForm({ open: true })}><Plus size={16} /> Tambah User</button>}
      />
      {!users ? (
        <Loading />
      ) : (
        <div className="panel overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Nama</th><th>Username</th><th>Role</th><th>Status</th><th>Dibuat</th><th></th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="font-bold">{u.name}{u.id === me.id && <span className="ml-2 badge badge--purple">Anda</span>}</td>
                  <td className="font-mono">{u.username}</td>
                  <td>{ROLE_LABEL[u.role]}</td>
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
  const [f, setF] = useState({ username: '', name: '', role: 'ADMIN_OPS', password: '', aktif: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setF(user ? { username: user.username, name: user.name, role: user.role, password: '', aktif: user.aktif } : { username: '', name: '', role: 'ADMIN_OPS', password: '', aktif: true });
  }, [open, user]);

  const submit = async () => {
    setSaving(true);
    try {
      const r = user
        ? await api(`/api/users/${user.id}`, { method: 'PATCH', json: { name: f.name, role: f.role, aktif: f.aktif, password: f.password || undefined } })
        : await api('/api/users', { method: 'POST', json: f });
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
      title={user ? `Edit ${user.name}` : 'Tambah User'}
      onClose={onClose}
      footer={<><button className="btn btn--secondary" onClick={onClose}>Batal</button><button className="btn btn--primary" onClick={submit} disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan'}</button></>}
    >
      <Field label="Username"><input className="form-input" value={f.username} disabled={!!user} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
      <Field label="Nama"><input className="form-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Role">
        <select className="form-input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
          <option value="ADMIN_OPS">Admin OPS (requester)</option>
          <option value="ADMIN_RESI">Operator Resi</option>
          <option value="PACKER">Packer</option>
          <option value="ADMIN_WH">Leader Warehouse</option>
        </select>
        <span className="block mt-1 text-xs text-[var(--text-muted)]">{ROLE_DESC[f.role as Role]}</span>
      </Field>
      <Field label={user ? 'Password baru (kosongkan kalau tidak diganti)' : 'Password'}>
        <input type="password" className="form-input" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      </Field>
      {user && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-purple-700 w-4 h-4" checked={f.aktif} onChange={(e) => setF({ ...f, aktif: e.target.checked })} /> Akun aktif
        </label>
      )}
    </Modal>
  );
}
