import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader } from "@/components/ui-kit";
import { Plus, PencilSimple, Trash, UsersThree } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const ROLE_LABEL = { owner: "Owner", warehouse_admin: "Admin Gudang", branch_staff: "Staff Cabang" };
const ROLE_CLS = { owner: "bg-purple-100 text-purple-800", warehouse_admin: "bg-blue-100 text-blue-800", branch_staff: "bg-green-100 text-green-800" };
const empty = { email: "", password: "", name: "", role: "branch_staff", branch_id: "" };

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);

  const load = () => api.get("/users").then((r) => setUsers(r.data));
  useEffect(() => { load(); api.get("/branches").then((r) => setBranches(r.data)); }, []);

  const openNew = () => { setEditing(null); setForm(empty); setOpen(true); };
  const openEdit = (u) => { setEditing(u); setForm({ email: u.email, password: "", name: u.name, role: u.role, branch_id: u.branch_id || "" }); setOpen(true); };

  const save = async () => {
    if (!form.name.trim()) return toast.error("Nama wajib diisi");
    if (form.role === "branch_staff" && !form.branch_id) return toast.error("Pilih cabang untuk Staff Cabang");
    try {
      if (editing) {
        const body = { name: form.name, role: form.role, branch_id: form.role === "branch_staff" ? form.branch_id : null };
        if (form.password) body.password = form.password;
        await api.put(`/users/${editing.id}`, body);
        toast.success("User diperbarui");
      } else {
        if (!form.email.trim()) return toast.error("Email wajib diisi");
        if (!form.password || form.password.length < 4) return toast.error("Password minimal 4 karakter");
        await api.post("/users", { email: form.email, password: form.password, name: form.name, role: form.role, branch_id: form.role === "branch_staff" ? form.branch_id : null });
        toast.success("User ditambahkan");
      }
      setOpen(false); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const del = async (u) => {
    if (!window.confirm(`Hapus user "${u.name}" (${u.email})?`)) return;
    try { await api.delete(`/users/${u.id}`); toast.success("User dihapus"); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  return (
    <div>
      <PageHeader title="Manajemen User" subtitle="Kelola akun Admin Gudang & Staff Cabang, serta penugasan cabang."
        action={<button data-testid="add-user-btn" onClick={openNew} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(221,83%,45%)] transition-colors"><Plus size={18} weight="bold" /> Tambah User</button>} />

      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr><th className="text-left px-4 py-3">Nama</th><th className="text-left px-4 py-3">Email</th><th className="text-left px-4 py-3">Role</th><th className="text-left px-4 py-3">Cabang</th><th className="px-4 py-3 w-28"></th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`user-row-${u.id}`}>
                <td className="px-4 py-3 font-medium">{u.name}</td>
                <td className="px-4 py-3 text-muted-foreground">{u.email}</td>
                <td className="px-4 py-3"><span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${ROLE_CLS[u.role] || "bg-slate-100 text-slate-700"}`}>{ROLE_LABEL[u.role] || u.role}</span></td>
                <td className="px-4 py-3 text-muted-foreground">{u.branch_name || "-"}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {u.role === "owner" ? <span className="text-xs text-muted-foreground">Terkunci</span> : <>
                    <button data-testid={`edit-user-${u.id}`} onClick={() => openEdit(u)} className="text-primary hover:bg-blue-50 rounded p-1.5 inline-flex mr-1"><PencilSimple size={16} /></button>
                    <button data-testid={`del-user-${u.id}`} onClick={() => del(u)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button>
                  </>}
                </td>
              </tr>
            ))}
            {users.length === 0 && <tr><td colSpan={5} className="px-4 py-12 text-center text-muted-foreground"><UsersThree size={28} className="mx-auto mb-2 opacity-40" />Belum ada user.</td></tr>}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Ubah User" : "Tambah User"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Nama</label><input data-testid="user-name-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="cth: Budi" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Email</label><input data-testid="user-email-input" type="email" value={form.email} disabled={!!editing} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="email@contoh.com" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none disabled:bg-slate-100 disabled:text-muted-foreground" /></div>
            <div><label className="text-sm font-medium">Password {editing && <span className="text-xs text-muted-foreground font-normal">(kosongkan jika tidak diubah)</span>}</label><input data-testid="user-password-input" type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="minimal 4 karakter" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Role</label>
              <select data-testid="user-role-select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                <option value="branch_staff">Staff Cabang</option>
                <option value="warehouse_admin">Admin Gudang</option>
              </select>
            </div>
            {form.role === "branch_staff" && (
              <div><label className="text-sm font-medium">Ditugaskan ke Cabang</label>
                <select data-testid="user-branch-select" value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                  <option value="">-- Pilih Cabang --</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            )}
          </div>
          <DialogFooter><button data-testid="save-user-btn" onClick={save} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
