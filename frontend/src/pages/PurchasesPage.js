import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { Plus, Trash, ShoppingCart, HandCoins } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const emptyForm = { date: new Date().toISOString().slice(0, 10), supplier: "", description: "", total_amount: "", payment_type: "full", dp_amount: "", payment_method: "cash" };

export default function PurchasesPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [payFor, setPayFor] = useState(null);
  const [payAmt, setPayAmt] = useState("");
  const [payMethod, setPayMethod] = useState("cash");

  const load = () => api.get("/finance/purchases", { params: { month } }).then((r) => setItems(r.data));
  useEffect(() => { load(); }, [month]);

  const save = async () => {
    if (!form.supplier.trim()) return toast.error("Nama supplier wajib diisi");
    if (!form.total_amount || Number(form.total_amount) <= 0) return toast.error("Total pembelian harus lebih dari 0");
    if (form.payment_type === "dp") {
      const dp = Number(form.dp_amount);
      if (!dp || dp <= 0 || dp >= Number(form.total_amount)) return toast.error("DP harus > 0 dan < total pembelian");
    }
    try {
      await api.post("/finance/purchases", {
        date: form.date, supplier: form.supplier, description: form.description,
        total_amount: Number(form.total_amount), payment_type: form.payment_type,
        dp_amount: form.payment_type === "dp" ? Number(form.dp_amount) : 0,
        payment_method: form.payment_method,
      });
      toast.success(form.payment_method === "transfer" ? "Pembelian dicatat, saldo Rekening terpotong" : "Pembelian dicatat, saldo Cash terpotong");
      setOpen(false); setForm(emptyForm); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const doPay = async () => {
    const amt = Number(payAmt);
    if (!amt || amt <= 0) return toast.error("Nominal pembayaran harus lebih dari 0");
    try {
      await api.post(`/finance/purchases/${payFor.id}/pay`, { amount: amt, payment_method: payMethod });
      toast.success(payMethod === "transfer" ? "Pembayaran dicatat, saldo Rekening terpotong" : "Pembayaran dicatat, saldo Cash terpotong");
      setPayFor(null); setPayAmt(""); setPayMethod("cash"); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const del = async (p) => {
    if (!window.confirm(`Hapus pembelian dari "${p.supplier}"?`)) return;
    try { await api.delete(`/finance/purchases/${p.id}`); toast.success("Dihapus"); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  const totalBeli = items.reduce((a, b) => a + (b.total_amount || 0), 0);
  const totalBayar = items.reduce((a, b) => a + (b.paid_amount || 0), 0);
  const totalSisa = items.reduce((a, b) => a + (b.remaining || 0), 0);

  return (
    <div>
      <PageHeader title="Pembelian Supplier" subtitle="Catat pembelian barang. Nominal yang dibayar langsung memotong Saldo Usaha Utama. DP menyisakan sisa pembayaran." action={
        <button data-testid="add-purchase-btn" onClick={() => setOpen(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Pembelian Baru</button>
      } />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <input data-testid="purchase-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        <div className="flex gap-3 text-sm">
          <div className="bg-white border border-border rounded-md px-4 py-2"><span className="text-muted-foreground text-xs block">Total Belanja</span><b className="tabular-nums">{rp(totalBeli)}</b></div>
          <div className="bg-white border border-border rounded-md px-4 py-2"><span className="text-muted-foreground text-xs block">Sudah Dibayar</span><b className="tabular-nums text-green-700">{rp(totalBayar)}</b></div>
          <div className="bg-white border border-border rounded-md px-4 py-2"><span className="text-muted-foreground text-xs block">Sisa Hutang</span><b className="tabular-nums text-amber-600">{rp(totalSisa)}</b></div>
        </div>
      </div>

      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[820px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr><th className="text-left px-4 py-3">Tanggal</th><th className="text-left px-4 py-3">Supplier</th><th className="text-left px-4 py-3">Keterangan</th><th className="text-right px-4 py-3">Total</th><th className="text-right px-4 py-3">Dibayar</th><th className="text-right px-4 py-3">Sisa</th><th className="text-center px-4 py-3">Status</th><th className="px-4 py-3"></th></tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`purchase-row-${p.id}`}>
                <td className="px-4 py-3 tabular-nums">{p.date}</td>
                <td className="px-4 py-3 font-medium">{p.supplier}</td>
                <td className="px-4 py-3 text-muted-foreground">{p.description || "-"}</td>
                <td className="px-4 py-3 text-right tabular-nums">{rp(p.total_amount)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-green-700">{rp(p.paid_amount)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-amber-600">{rp(p.remaining)}</td>
                <td className="px-4 py-3 text-center">{p.status === "lunas" ? <span className="inline-flex px-2.5 py-1 rounded-full bg-green-100 text-green-800 text-xs font-semibold">Lunas</span> : <span className="inline-flex px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold">DP · Belum Lunas</span>}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {p.status !== "lunas" && <button data-testid={`pay-purchase-${p.id}`} onClick={() => { setPayFor(p); setPayAmt(String(p.remaining)); }} className="text-primary hover:bg-blue-50 rounded p-1.5 inline-flex mr-1" title="Bayar sisa"><HandCoins size={17} weight="bold" /></button>}
                  <button data-testid={`del-purchase-${p.id}`} onClick={() => del(p)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={8} className="px-4 py-12 text-center text-muted-foreground"><ShoppingCart size={28} className="mx-auto mb-2 opacity-40" />Belum ada pembelian bulan ini.</td></tr>}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Pembelian Supplier Baru</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Tanggal</label><input data-testid="purchase-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Supplier</label><input data-testid="purchase-supplier" value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} placeholder="cth: PT Sumber Makmur" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Keterangan</label><input data-testid="purchase-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="cth: Stok minuman & snack" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Total Pembelian (Rp)</label><MoneyInput data-testid="purchase-total" value={form.total_amount} onChange={(v) => setForm({ ...form, total_amount: v })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Jenis Pembayaran</label>
              <div className="mt-1 flex gap-2">
                <button type="button" data-testid="pay-type-full" onClick={() => setForm({ ...form, payment_type: "full" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${form.payment_type === "full" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Bayar Lunas</button>
                <button type="button" data-testid="pay-type-dp" onClick={() => setForm({ ...form, payment_type: "dp" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${form.payment_type === "dp" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Bayar DP</button>
              </div>
            </div>
            {form.payment_type === "dp" && (
              <div><label className="text-sm font-medium">Nominal DP (Rp)</label><MoneyInput data-testid="purchase-dp" value={form.dp_amount} onChange={(v) => setForm({ ...form, dp_amount: v })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                {form.total_amount && form.dp_amount && Number(form.dp_amount) < Number(form.total_amount) && <p className="text-xs text-amber-600 mt-1">Sisa pembayaran: {rp(Number(form.total_amount) - Number(form.dp_amount))}</p>}
              </div>
            )}
            <div><label className="text-sm font-medium">Metode Pembayaran</label>
              <div className="mt-1 flex gap-2">
                <button type="button" data-testid="purchase-method-cash" onClick={() => setForm({ ...form, payment_method: "cash" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${form.payment_method === "cash" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Cash</button>
                <button type="button" data-testid="purchase-method-transfer" onClick={() => setForm({ ...form, payment_method: "transfer" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${form.payment_method === "transfer" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Transfer</button>
              </div>
            </div>
          </div>
          <DialogFooter><button data-testid="save-purchase-btn" onClick={save} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!payFor} onOpenChange={(o) => !o && setPayFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Bayar Sisa — {payFor?.supplier}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Sisa pembayaran saat ini: <b className="text-amber-600">{rp(payFor?.remaining || 0)}</b>. Nominal ini akan memotong saldo sesuai metode pembayaran.</p>
          <div><label className="text-sm font-medium">Nominal Bayar (Rp)</label><MoneyInput data-testid="pay-amount-input" value={payAmt} onChange={(v) => setPayAmt(v)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          <div><label className="text-sm font-medium">Metode Pembayaran</label>
            <div className="mt-1 flex gap-2">
              <button type="button" data-testid="pay-method-cash" onClick={() => setPayMethod("cash")} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${payMethod === "cash" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Cash</button>
              <button type="button" data-testid="pay-method-transfer" onClick={() => setPayMethod("transfer")} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${payMethod === "transfer" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Transfer</button>
            </div>
          </div>
          <DialogFooter><button data-testid="confirm-pay-btn" onClick={doPay} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Bayar</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
