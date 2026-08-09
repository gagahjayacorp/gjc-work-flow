import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { Bank, Plus, Trash, ArrowDown, ArrowUp, Gear, Warning, TrendUp, TrendDown } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export default function FinancePage() {
  const [sum, setSum] = useState(null);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [cashIn, setCashIn] = useState([]);
  const [openCash, setOpenCash] = useState(false);
  const [openBal, setOpenBal] = useState(false);
  const [openReset, setOpenReset] = useState(false);
  const [cform, setForm] = useState({ date: new Date().toISOString().slice(0, 10), source: "Transfer", description: "", amount: "" });
  const [balInput, setBalInput] = useState("");
  const [resetText, setResetText] = useState("");

  const loadSummary = () => api.get("/finance/summary").then((r) => setSum(r.data));
  const loadCashIn = () => api.get("/finance/cash-in", { params: { month } }).then((r) => setCashIn(r.data));
  useEffect(() => { loadSummary(); }, []);
  useEffect(() => { loadCashIn(); }, [month]);

  const saveCash = async () => {
    if (!cform_valid()) return;
    try {
      await api.post("/finance/cash-in", { date: cform.date, source: cform.source, description: cform.description, amount: Number(cform.amount) });
      toast.success("Uang masuk dicatat & saldo bertambah");
      setOpenCash(false); setForm({ date: new Date().toISOString().slice(0, 10), source: "Transfer", description: "", amount: "" });
      loadSummary(); loadCashIn();
    } catch (e) { toast.error(apiErr(e)); }
  };
  const cform_valid = () => {
    if (!cform.amount || Number(cform.amount) <= 0) { toast.error("Nominal harus lebih dari 0"); return false; }
    return true;
  };

  const delCash = async (id) => {
    try { await api.delete(`/finance/cash-in/${id}`); toast.success("Dihapus"); loadSummary(); loadCashIn(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  const saveBal = async () => {
    try {
      await api.post("/finance/opening-balance", { amount: Number(balInput) || 0 });
      toast.success("Saldo awal diperbarui"); setOpenBal(false); loadSummary();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const doReset = async () => {
    if (resetText !== "RESET") return toast.error('Ketik "RESET" untuk konfirmasi');
    try {
      await api.post("/admin/reset-data");
      toast.success("Semua data transaksi & stok telah direset");
      setOpenReset(false); setResetText(""); loadSummary(); loadCashIn();
    } catch (e) { toast.error(apiErr(e)); }
  };

  if (!sum) return <div className="text-muted-foreground">Memuat…</div>;

  return (
    <div>
      <PageHeader title="Saldo Usaha Utama" subtitle="Arus kas usaha real-time. Otomatis bertambah dari closing cabang & uang masuk, berkurang dari OPEX & pembelian supplier." action={
        <div className="flex gap-2">
          <button data-testid="set-balance-btn" onClick={() => { setBalInput(String(sum.opening_balance || 0)); setOpenBal(true); }} className="h-10 px-4 rounded-md border border-border font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors"><Gear size={18} weight="bold" /> Saldo Awal</button>
          <button data-testid="add-cashin-btn" onClick={() => setOpenCash(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(221,83%,45%)] transition-colors"><Plus size={18} weight="bold" /> Uang Masuk</button>
        </div>
      } />

      <div className="bg-gradient-to-br from-[hsl(221,83%,53%)] to-[hsl(221,83%,38%)] text-white rounded-lg p-6 mb-6" data-testid="main-balance-card">
        <div className="flex items-center gap-2 text-white/70 text-xs uppercase tracking-[0.15em] font-semibold"><Bank size={16} weight="bold" /> Saldo Usaha Utama</div>
        <div className="font-head text-4xl sm:text-5xl font-extrabold mt-2 tracking-tight" data-testid="main-balance-value">{rp(sum.balance)}</div>
        <div className="text-white/70 text-sm mt-2">Saldo Awal {rp(sum.opening_balance)} · Total Masuk {rp(sum.total_in)} · Total Keluar {rp(sum.total_out)}</div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Masuk Hari Ini</span><span className="h-9 w-9 rounded-md bg-green-50 text-green-700 flex items-center justify-center"><ArrowDown size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3 text-green-700" data-testid="today-in">{rp(sum.today.in)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Keluar Hari Ini</span><span className="h-9 w-9 rounded-md bg-red-50 text-red-600 flex items-center justify-center"><ArrowUp size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3 text-red-600" data-testid="today-out">{rp(sum.today.out)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Masuk Bulan Ini</span><span className="h-9 w-9 rounded-md bg-green-50 text-green-700 flex items-center justify-center"><TrendUp size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3 text-green-700" data-testid="month-in">{rp(sum.month.in)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Keluar Bulan Ini</span><span className="h-9 w-9 rounded-md bg-red-50 text-red-600 flex items-center justify-center"><TrendDown size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3 text-red-600" data-testid="month-out">{rp(sum.month.out)}</div></div>
      </div>

      {sum.outstanding_supplier > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-md p-4 mb-6 flex items-center gap-3" data-testid="outstanding-card">
          <Warning size={22} weight="fill" className="text-amber-600" />
          <div className="text-sm">Sisa hutang ke supplier (DP belum lunas): <b className="text-amber-700">{rp(sum.outstanding_supplier)}</b> — nominal ini belum terpotong dari saldo sampai dibayar.</div>
        </div>
      )}

      <div className="flex items-center justify-between mb-3">
        <h2 className="font-head text-lg font-bold">Uang Masuk Manual</h2>
        <input data-testid="cashin-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
      </div>
      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider"><tr><th className="text-left px-4 py-3">Tanggal</th><th className="text-left px-4 py-3">Sumber</th><th className="text-left px-4 py-3">Keterangan</th><th className="text-right px-4 py-3">Nominal</th><th className="px-4 py-3"></th></tr></thead>
          <tbody>
            {cashIn.map((c) => (
              <tr key={c.id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`cashin-row-${c.id}`}>
                <td className="px-4 py-3 tabular-nums">{c.date}</td>
                <td className="px-4 py-3"><span className="inline-flex px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-xs font-semibold">{c.source}</span></td>
                <td className="px-4 py-3">{c.description || "-"}</td>
                <td className="px-4 py-3 text-right tabular-nums font-semibold text-green-700">{rp(c.amount)}</td>
                <td className="px-4 py-3 text-right"><button data-testid={`del-cashin-${c.id}`} onClick={() => delCash(c.id)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button></td>
              </tr>
            ))}
            {cashIn.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">Belum ada uang masuk manual bulan ini.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="mt-10 border border-red-200 rounded-md p-5 bg-red-50/40">
        <h2 className="font-head text-base font-bold text-red-700 flex items-center gap-2"><Warning size={18} weight="fill" /> Zona Berbahaya</h2>
        <p className="text-sm text-muted-foreground mt-1 mb-3">Reset semua data transaksi & stok (closing, refill, barang masuk, OPEX, stok, pembelian, arus kas). Produk/SKU, user, dan cabang tetap aman.</p>
        <button data-testid="reset-data-btn" onClick={() => setOpenReset(true)} className="h-10 px-4 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors">Reset All Data</button>
      </div>

      <Dialog open={openCash} onOpenChange={setOpenCash}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Uang Masuk</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Tanggal</label><input data-testid="cashin-date" type="date" value={cform.date} onChange={(e) => setForm({ ...cform, date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Sumber</label>
              <select data-testid="cashin-source" value={cform.source} onChange={(e) => setForm({ ...cform, source: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                <option value="Transfer">Transfer</option>
                <option value="Setoran Modal">Setoran Modal</option>
                <option value="Lainnya">Lainnya</option>
              </select>
            </div>
            <div><label className="text-sm font-medium">Keterangan</label><input data-testid="cashin-desc" value={cform.description} onChange={(e) => setForm({ ...cform, description: e.target.value })} placeholder="cth: Transfer dari rekening pribadi" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Nominal (Rp)</label><input data-testid="cashin-amount" type="number" min="0" value={cform.amount} onChange={(e) => setForm({ ...cform, amount: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-cashin-btn" onClick={saveCash} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openBal} onOpenChange={setOpenBal}>
        <DialogContent>
          <DialogHeader><DialogTitle>Set Saldo Awal (Modal Awal)</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Titik mulai saldo usaha. Semua closing, uang masuk, OPEX, dan pembelian dihitung di atas nilai ini.</p>
          <input data-testid="balance-input" type="number" value={balInput} onChange={(e) => setBalInput(e.target.value)} className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <DialogFooter><button data-testid="save-balance-btn" onClick={saveBal} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openReset} onOpenChange={setOpenReset}>
        <DialogContent>
          <DialogHeader><DialogTitle className="text-red-700">Reset Semua Data?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Tindakan ini <b>tidak bisa dibatalkan</b>. Semua transaksi & stok akan dihapus. Ketik <b>RESET</b> untuk melanjutkan.</p>
          <input data-testid="reset-confirm-input" value={resetText} onChange={(e) => setResetText(e.target.value)} placeholder="RESET" className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-red-500 focus:outline-none" />
          <DialogFooter><button data-testid="confirm-reset-btn" onClick={doReset} className="h-10 px-5 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors">Ya, Reset Sekarang</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
