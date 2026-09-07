import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { Bank, Plus, Trash, ArrowDown, ArrowUp, Gear, Warning, TrendUp, TrendDown, Money, Wallet, ArrowsLeftRight, Sliders } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export default function FinancePage() {
  const [sum, setSum] = useState(null);
  const [bal, setBal] = useState(null);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [cashIn, setCashIn] = useState([]);
  const [openCash, setOpenCash] = useState(false);
  const [openBal, setOpenBal] = useState(false);
  const [openReset, setOpenReset] = useState(false);
  const [openInit, setOpenInit] = useState(false);
  const [openAdjust, setOpenAdjust] = useState(false);
  const [openSetor, setOpenSetor] = useState(false);
  const [initForm, setInitForm] = useState({ cash: "", bank: "" });
  const [adjForm, setAdjForm] = useState({ account: "cash", target: "", note: "" });
  const [setorForm, setSetorForm] = useState({ amount: "", note: "" });
  const [cform, setForm] = useState({ date: new Date().toISOString().slice(0, 10), source: "Transfer", description: "", amount: "" });
  const [balInput, setBalInput] = useState("");
  const [resetText, setResetText] = useState("");

  const loadSummary = () => api.get("/finance/summary").then((r) => setSum(r.data));
  const loadBalances = () => api.get("/finance/balances").then((r) => setBal(r.data));
  const loadCashIn = () => api.get("/finance/cash-in", { params: { month } }).then((r) => setCashIn(r.data));
  useEffect(() => { loadSummary(); loadBalances(); }, []);
  useEffect(() => { loadCashIn(); }, [month]);

  const saveInit = async () => {
    try {
      await api.post("/finance/balances/init", { cash: Number(initForm.cash) || 0, bank: Number(initForm.bank) || 0 });
      toast.success("Saldo awal Cash & Rekening diaktifkan");
      setOpenInit(false); loadBalances();
    } catch (e) { toast.error(apiErr(e)); }
  };
  const saveAdjust = async () => {
    if (adjForm.target === "") return toast.error("Isi nominal saldo yang benar");
    try {
      await api.post("/finance/balances/adjust", { account: adjForm.account, target: Number(adjForm.target) || 0, note: adjForm.note });
      toast.success("Saldo disesuaikan");
      setOpenAdjust(false); setAdjForm({ account: "cash", target: "", note: "" }); loadBalances();
    } catch (e) { toast.error(apiErr(e)); }
  };
  const saveSetor = async () => {
    if (!setorForm.amount || Number(setorForm.amount) <= 0) return toast.error("Nominal harus lebih dari 0");
    try {
      await api.post("/finance/setor-tunai", { amount: Number(setorForm.amount), note: setorForm.note });
      toast.success("Setor tunai berhasil — Cash berkurang, Rekening bertambah");
      setOpenSetor(false); setSetorForm({ amount: "", note: "" }); loadBalances();
    } catch (e) { toast.error(apiErr(e)); }
  };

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
          <button data-testid="add-cashin-btn" onClick={() => setOpenCash(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Uang Masuk</button>
        </div>
      } />

      <div className="mb-8" data-testid="balance-tracking-section">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
          <h2 className="font-head text-lg font-bold flex items-center gap-2"><Wallet size={20} weight="bold" className="text-primary" /> Saldo Cash & Rekening</h2>
          {bal?.activated ? (
            <div className="flex gap-2 flex-wrap">
              <button data-testid="setor-tunai-btn" onClick={() => { setSetorForm({ amount: "", note: "" }); setOpenSetor(true); }} className="h-9 px-3 rounded-md border border-border font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 transition-colors"><ArrowsLeftRight size={16} weight="bold" /> Setor Tunai</button>
              <button data-testid="adjust-balance-btn" onClick={() => { setAdjForm({ account: "cash", target: String(bal.cash), note: "" }); setOpenAdjust(true); }} className="h-9 px-3 rounded-md border border-border font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 transition-colors"><Sliders size={16} weight="bold" /> Penyesuaian</button>
              <button data-testid="edit-init-balance-btn" onClick={() => { setInitForm({ cash: String(bal.cash_opening), bank: String(bal.bank_opening) }); setOpenInit(true); }} className="h-9 px-3 rounded-md border border-border font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 transition-colors"><Gear size={16} weight="bold" /> Saldo Awal</button>
            </div>
          ) : (
            <button data-testid="init-balance-btn" onClick={() => { setInitForm({ cash: "", bank: "" }); setOpenInit(true); }} className="h-9 px-4 rounded-md bg-primary text-white font-semibold text-sm flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={16} weight="bold" /> Aktifkan Pelacakan Saldo</button>
          )}
        </div>
        {bal?.activated ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-gradient-to-br from-[hsl(352,72%,45%)] to-[hsl(352,72%,30%)] text-white rounded-lg p-6 sm:col-span-1" data-testid="total-balance-card">
              <div className="flex items-center gap-2 text-white/70 text-xs uppercase tracking-[0.15em] font-semibold"><Bank size={16} weight="bold" /> Total Saldo</div>
              <div className="font-head text-3xl sm:text-4xl font-extrabold mt-2 tracking-tight" data-testid="total-balance-value">{rp(bal.total)}</div>
              <div className="text-white/70 text-sm mt-1">Cash + Rekening</div>
            </div>
            <div className="bg-white border border-border rounded-lg p-6" data-testid="cash-balance-card">
              <div className="flex items-center gap-2 text-muted-foreground text-xs uppercase tracking-[0.15em] font-semibold"><Money size={16} weight="bold" className="text-green-700" /> Saldo Cash</div>
              <div className="font-head text-3xl font-extrabold mt-2 tracking-tight text-green-700" data-testid="cash-balance-value">{rp(bal.cash)}</div>
              <div className="text-muted-foreground text-sm mt-1">Uang tunai fisik</div>
            </div>
            <div className="bg-white border border-border rounded-lg p-6" data-testid="bank-balance-card">
              <div className="flex items-center gap-2 text-muted-foreground text-xs uppercase tracking-[0.15em] font-semibold"><Bank size={16} weight="bold" className="text-blue-700" /> Saldo Rekening</div>
              <div className="font-head text-3xl font-extrabold mt-2 tracking-tight text-blue-700" data-testid="bank-balance-value">{rp(bal.bank)}</div>
              <div className="text-muted-foreground text-sm mt-1">Saldo bank / transfer / QRIS</div>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-dashed border-border rounded-lg p-6 text-center text-muted-foreground" data-testid="balance-inactive-notice">
            Pelacakan saldo Cash & Rekening belum aktif. Klik <b>Aktifkan Pelacakan Saldo</b> untuk mengatur saldo awal. Setelah aktif, closing cabang (Cash→Cash, QRIS→Rekening), penjualan langsung, OPEX, dan pembayaran supplier otomatis tercatat.
          </div>
        )}
      </div>

      <div className="bg-gradient-to-br from-[hsl(352,72%,45%)] to-[hsl(352,72%,30%)] text-white rounded-lg p-6 mb-6" data-testid="main-balance-card">
        <div className="flex items-center gap-2 text-white/70 text-xs uppercase tracking-[0.15em] font-semibold"><Bank size={16} weight="bold" /> Saldo Usaha Utama</div>
        <div className="font-head text-4xl sm:text-5xl font-extrabold mt-2 tracking-tight" data-testid="main-balance-value">{rp(sum.balance)}</div>
        <div className="text-white/70 text-sm mt-2">Saldo Awal {rp(sum.opening_balance)} · Total Masuk {rp(sum.total_in)} · Total Keluar {rp(sum.total_out)}</div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Masuk Hari Ini</span><span className="h-9 w-9 rounded-md bg-green-50 text-green-700 flex items-center justify-center"><ArrowDown size={18} weight="bold" /></span></div><div className="font-head text-base sm:text-2xl font-extrabold mt-3 leading-tight whitespace-nowrap text-green-700" data-testid="today-in">{rp(sum.today.in)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Keluar Hari Ini</span><span className="h-9 w-9 rounded-md bg-red-50 text-red-600 flex items-center justify-center"><ArrowUp size={18} weight="bold" /></span></div><div className="font-head text-base sm:text-2xl font-extrabold mt-3 leading-tight whitespace-nowrap text-red-600" data-testid="today-out">{rp(sum.today.out)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Masuk Bulan Ini</span><span className="h-9 w-9 rounded-md bg-green-50 text-green-700 flex items-center justify-center"><TrendUp size={18} weight="bold" /></span></div><div className="font-head text-base sm:text-2xl font-extrabold mt-3 leading-tight whitespace-nowrap text-green-700" data-testid="month-in">{rp(sum.month.in)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Keluar Bulan Ini</span><span className="h-9 w-9 rounded-md bg-red-50 text-red-600 flex items-center justify-center"><TrendDown size={18} weight="bold" /></span></div><div className="font-head text-base sm:text-2xl font-extrabold mt-3 leading-tight whitespace-nowrap text-red-600" data-testid="month-out">{rp(sum.month.out)}</div></div>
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
            <div><label className="text-sm font-medium">Nominal (Rp)</label><MoneyInput data-testid="cashin-amount" value={cform.amount} onChange={(v) => setForm({ ...cform, amount: v })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-cashin-btn" onClick={saveCash} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openBal} onOpenChange={setOpenBal}>
        <DialogContent>
          <DialogHeader><DialogTitle>Set Saldo Awal (Modal Awal)</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Titik mulai saldo usaha. Semua closing, uang masuk, OPEX, dan pembelian dihitung di atas nilai ini.</p>
          <MoneyInput data-testid="balance-input" value={balInput} onChange={(v) => setBalInput(v)} className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <DialogFooter><button data-testid="save-balance-btn" onClick={saveBal} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openInit} onOpenChange={setOpenInit}>
        <DialogContent>
          <DialogHeader><DialogTitle>{bal?.activated ? "Ubah Saldo Awal Cash & Rekening" : "Aktifkan Pelacakan Saldo"}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Masukkan saldo awal saat ini. Tracking dimulai dari titik ini — transaksi setelah aktif akan menambah/mengurangi saldo otomatis.</p>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Saldo Awal Cash (Rp)</label><MoneyInput data-testid="init-cash-input" value={initForm.cash} onChange={(v) => setInitForm({ ...initForm, cash: v })} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Saldo Awal Rekening (Rp)</label><MoneyInput data-testid="init-bank-input" value={initForm.bank} onChange={(v) => setInitForm({ ...initForm, bank: v })} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-init-btn" onClick={saveInit} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openAdjust} onOpenChange={setOpenAdjust}>
        <DialogContent>
          <DialogHeader><DialogTitle>Penyesuaian Saldo</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Koreksi saldo bila ada selisih dengan kondisi riil. Masukkan nilai saldo yang benar — sistem mencatat selisihnya sebagai penyesuaian.</p>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Akun</label>
              <select data-testid="adjust-account" value={adjForm.account} onChange={(e) => setAdjForm({ ...adjForm, account: e.target.value, target: String(e.target.value === "cash" ? (bal?.cash ?? 0) : (bal?.bank ?? 0)) })} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                <option value="cash">Cash (saat ini {rp(bal?.cash || 0)})</option>
                <option value="bank">Rekening (saat ini {rp(bal?.bank || 0)})</option>
              </select>
            </div>
            <div><label className="text-sm font-medium">Saldo Seharusnya (Rp)</label><MoneyInput data-testid="adjust-target" value={adjForm.target} onChange={(v) => setAdjForm({ ...adjForm, target: v })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Catatan (opsional)</label><input data-testid="adjust-note" value={adjForm.note} onChange={(e) => setAdjForm({ ...adjForm, note: e.target.value })} placeholder="cth: selisih hitung fisik" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-adjust-btn" onClick={saveAdjust} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan Penyesuaian</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openSetor} onOpenChange={setOpenSetor}>
        <DialogContent>
          <DialogHeader><DialogTitle>Setor Tunai (Cash → Rekening)</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Memindahkan uang tunai ke rekening bank. Saldo Cash berkurang, saldo Rekening bertambah dengan nominal yang sama.</p>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Nominal Setor (Rp)</label><MoneyInput data-testid="setor-amount-input" value={setorForm.amount} onChange={(v) => setSetorForm({ ...setorForm, amount: v })} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Catatan (opsional)</label><input data-testid="setor-note-input" value={setorForm.note} onChange={(e) => setSetorForm({ ...setorForm, note: e.target.value })} placeholder="cth: setor ke BCA" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-setor-btn" onClick={saveSetor} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Setor</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openReset} onOpenChange={setOpenReset}>        <DialogContent>
          <DialogHeader><DialogTitle className="text-red-700">Reset Semua Data?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Tindakan ini <b>tidak bisa dibatalkan</b>. Semua transaksi & stok akan dihapus. Ketik <b>RESET</b> untuk melanjutkan.</p>
          <input data-testid="reset-confirm-input" value={resetText} onChange={(e) => setResetText(e.target.value)} placeholder="RESET" className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-red-500 focus:outline-none" />
          <DialogFooter><button data-testid="confirm-reset-btn" onClick={doReset} className="h-10 px-5 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors">Ya, Reset Sekarang</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
