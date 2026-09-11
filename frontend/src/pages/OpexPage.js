import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { Plus, Trash, Wallet, PencilSimple } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const endOfMonth = (d) => {
  const dt = new Date(d + "T00:00:00");
  const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0);
  return last.toISOString().slice(0, 10);
};

export default function OpexPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState([]);
  const [branches, setBranches] = useState([]);
  const [open, setOpen] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ id: null, start_date: today, end_date: endOfMonth(today), description: "", amount: "", target: "head_office", payment_method: "cash" });

  const load = () => api.get("/opex", { params: { month } }).then((r) => setItems(r.data));
  useEffect(() => { load(); }, [month]);
  useEffect(() => { api.get("/branches").then((r) => setBranches(r.data)); }, []);

  const targetName = (id) => id === "head_office" ? "Head Office" : (branches.find((b) => b.id === id)?.name || id);

  const openNew = () => { const t = new Date().toISOString().slice(0, 10); setForm({ id: null, start_date: t, end_date: endOfMonth(t), description: "", amount: "", target: "head_office", payment_method: "cash" }); setOpen(true); };
  const openEdit = (o) => { setForm({ id: o.id, start_date: o.start_date, end_date: o.end_date, description: o.description, amount: String(Math.round(o.amount || 0)), target: o.target || "head_office", payment_method: o.payment_method || "cash" }); setOpen(true); };

  const save = async () => {
    if (!form.description.trim()) return toast.error("Keterangan wajib diisi");
    if (!form.amount || Number(form.amount) <= 0) return toast.error("Nominal harus lebih dari 0");
    if (!form.start_date || !form.end_date) return toast.error("Periode wajib diisi");
    if (form.end_date < form.start_date) return toast.error("Tanggal selesai tidak boleh sebelum tanggal mulai");
    const payload = { start_date: form.start_date, end_date: form.end_date, description: form.description, amount: Number(form.amount), target: form.target, target_name: targetName(form.target), payment_method: form.payment_method };
    try {
      if (form.id) { await api.put(`/opex/${form.id}`, payload); toast.success("Biaya operasional diperbarui"); }
      else { await api.post("/opex", payload); toast.success("Biaya operasional ditambahkan"); }
      setOpen(false); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const del = async (id) => {
    try { await api.delete(`/opex/${id}`); toast.success("Dihapus"); load(); } catch (e) { toast.error(apiErr(e)); }
  };

  const total = items.reduce((a, b) => a + (b.amount || 0), 0);

  return (
    <div>
      <PageHeader title="Biaya Operasional (OPEX)" subtitle="Input gaji karyawan & biaya operasional dengan periode (mulai s/d selesai). Di Laporan Profit dialokasikan proporsional sesuai hari overlap."
        action={<button data-testid="add-opex-btn" onClick={openNew} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Tambah OPEX</button>} />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <input data-testid="opex-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        <div className="bg-primary text-white rounded-md px-5 py-3">
          <span className="text-white/70 text-xs uppercase tracking-wider mr-3">Total OPEX Bulan Ini</span>
          <span className="font-head text-2xl font-extrabold" data-testid="opex-total">{rp(total)}</span>
        </div>
      </div>

      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr><th className="text-left px-4 py-3">Periode</th><th className="text-left px-4 py-3">Keterangan</th><th className="text-left px-4 py-3">Tujuan</th><th className="text-right px-4 py-3">Nominal</th><th className="px-4 py-3"></th></tr>
          </thead>
          <tbody>
            {items.map((o) => (
              <tr key={o.id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`opex-row-${o.id}`}>
                <td className="px-4 py-3 tabular-nums whitespace-nowrap">{o.start_date} <span className="text-muted-foreground">s/d</span> {o.end_date}</td>
                <td className="px-4 py-3 font-medium">{o.description}</td>
                <td className="px-4 py-3"><span className={`inline-flex text-xs font-semibold rounded px-2 py-0.5 ${o.target === "head_office" ? "bg-slate-100 text-slate-700" : "bg-blue-50 text-primary"}`}>{o.target_name || "Head Office"}</span></td>
                <td className="px-4 py-3 text-right tabular-nums">{rp(o.amount)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button data-testid={`edit-opex-${o.id}`} onClick={() => openEdit(o)} className="text-slate-500 hover:bg-slate-100 rounded p-1.5 inline-flex mr-1"><PencilSimple size={16} /></button>
                  <button data-testid={`del-opex-${o.id}`} onClick={() => del(o.id)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={5} className="px-4 py-12 text-center text-muted-foreground"><Wallet size={28} className="mx-auto mb-2 opacity-40" />Belum ada biaya operasional bulan ini.</td></tr>}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form.id ? "Edit Biaya Operasional" : "Tambah Biaya Operasional"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-sm font-medium">Tanggal Mulai</label><input data-testid="opex-start-input" type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
              <div><label className="text-sm font-medium">Tanggal Selesai</label><input data-testid="opex-end-input" type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            </div>
            <div><label className="text-sm font-medium">Keterangan</label><input data-testid="opex-desc-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="cth: Gaji karyawan, Listrik, Sewa" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Tujuan</label><select data-testid="opex-target-input" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none"><option value="head_office">Head Office</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
            <div><label className="text-sm font-medium">Metode Pembayaran</label>
              <div className="mt-1 flex gap-2">
                <button type="button" data-testid="opex-method-cash" onClick={() => setForm({ ...form, payment_method: "cash" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${form.payment_method === "cash" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Cash</button>
                <button type="button" data-testid="opex-method-transfer" onClick={() => setForm({ ...form, payment_method: "transfer" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${form.payment_method === "transfer" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Transfer</button>
              </div>
            </div>
            <div><label className="text-sm font-medium">Nominal (Rp)</label><MoneyInput data-testid="opex-amount-input" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-opex-btn" onClick={save} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
