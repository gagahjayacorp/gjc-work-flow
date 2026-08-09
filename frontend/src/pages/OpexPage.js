import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { Plus, Trash, Wallet } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export default function OpexPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), description: "", amount: "" });

  const load = () => api.get("/opex", { params: { month } }).then((r) => setItems(r.data));
  useEffect(() => { load(); }, [month]);

  const save = async () => {
    if (!form.description.trim()) return toast.error("Keterangan wajib diisi");
    if (!form.amount || Number(form.amount) <= 0) return toast.error("Nominal harus lebih dari 0");
    try {
      await api.post("/opex", { date: form.date, description: form.description, amount: Number(form.amount) });
      toast.success("Biaya operasional ditambahkan");
      setOpen(false); setForm({ date: new Date().toISOString().slice(0, 10), description: "", amount: "" }); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const del = async (id) => {
    try { await api.delete(`/opex/${id}`); toast.success("Dihapus"); load(); } catch (e) { toast.error(apiErr(e)); }
  };

  const total = items.reduce((a, b) => a + (b.amount || 0), 0);

  return (
    <div>
      <PageHeader title="Biaya Operasional (OPEX)" subtitle="Input gaji karyawan & biaya operasional bulanan. Otomatis mengurangi Net Profit di dashboard Owner."
        action={<button data-testid="add-opex-btn" onClick={() => setOpen(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Tambah OPEX</button>} />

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
            <tr><th className="text-left px-4 py-3">Tanggal</th><th className="text-left px-4 py-3">Keterangan</th><th className="text-right px-4 py-3">Nominal</th><th className="px-4 py-3"></th></tr>
          </thead>
          <tbody>
            {items.map((o) => (
              <tr key={o.id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`opex-row-${o.id}`}>
                <td className="px-4 py-3 tabular-nums">{o.date}</td>
                <td className="px-4 py-3 font-medium">{o.description}</td>
                <td className="px-4 py-3 text-right tabular-nums">{rp(o.amount)}</td>
                <td className="px-4 py-3 text-right"><button data-testid={`del-opex-${o.id}`} onClick={() => del(o.id)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={4} className="px-4 py-12 text-center text-muted-foreground"><Wallet size={28} className="mx-auto mb-2 opacity-40" />Belum ada biaya operasional bulan ini.</td></tr>}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Biaya Operasional</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Tanggal</label><input data-testid="opex-date-input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Keterangan</label><input data-testid="opex-desc-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="cth: Gaji karyawan, Listrik, Sewa" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Nominal (Rp)</label><input data-testid="opex-amount-input" type="number" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-opex-btn" onClick={save} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
