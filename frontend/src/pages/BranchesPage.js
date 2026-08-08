import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader } from "@/components/ui-kit";
import { Plus, PencilSimple, Trash, Storefront } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const empty = { name: "", code: "" };

export default function BranchesPage() {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);

  const load = () => api.get("/branches").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  const openNew = () => { setEditing(null); setForm(empty); setOpen(true); };
  const openEdit = (b) => { setEditing(b); setForm({ name: b.name, code: b.code || "" }); setOpen(true); };

  const save = async () => {
    if (!form.name.trim()) return toast.error("Nama cabang wajib diisi");
    try {
      if (editing) { await api.put(`/branches/${editing.id}`, form); toast.success("Cabang diperbarui"); }
      else { await api.post("/branches", form); toast.success("Cabang ditambahkan"); }
      setOpen(false); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const del = async (b) => {
    if (!window.confirm(`Hapus cabang "${b.name}"?`)) return;
    try { await api.delete(`/branches/${b.id}`); toast.success("Cabang dihapus"); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  return (
    <div>
      <PageHeader title="Manajemen Cabang" subtitle="Tambah, ubah, atau hapus cabang toko."
        action={<button data-testid="add-branch-btn" onClick={openNew} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(221,83%,45%)] transition-colors"><Plus size={18} weight="bold" /> Tambah Cabang</button>} />

      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[480px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr><th className="text-left px-4 py-3">Nama Cabang</th><th className="text-left px-4 py-3">Kode</th><th className="px-4 py-3 w-28"></th></tr>
          </thead>
          <tbody>
            {items.map((b) => (
              <tr key={b.id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`branch-row-${b.id}`}>
                <td className="px-4 py-3 font-medium">{b.name}</td>
                <td className="px-4 py-3 text-muted-foreground">{b.code || "-"}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button data-testid={`edit-branch-${b.id}`} onClick={() => openEdit(b)} className="text-primary hover:bg-blue-50 rounded p-1.5 inline-flex mr-1"><PencilSimple size={16} /></button>
                  <button data-testid={`del-branch-${b.id}`} onClick={() => del(b)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={3} className="px-4 py-12 text-center text-muted-foreground"><Storefront size={28} className="mx-auto mb-2 opacity-40" />Belum ada cabang.</td></tr>}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Ubah Cabang" : "Tambah Cabang"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Nama Cabang</label><input data-testid="branch-name-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="cth: Cabang 6" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Kode (opsional)</label><input data-testid="branch-code-input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="cth: CB6" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-branch-btn" onClick={save} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
