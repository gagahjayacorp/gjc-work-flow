import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { Bank, Plus, Trash, ArrowDown, ArrowUp, Gear, Warning, TrendUp, TrendDown, Money, Wallet, ArrowsLeftRight, Sliders, PencilSimple } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export default function FinancePage() {
  const [sum, setSum] = useState(null);
  const [bal, setBal] = useState(null);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [manual, setManual] = useState([]);
  const [setors, setSetors] = useState([]);
  const [openReset, setOpenReset] = useState(false);
  const [openArchive, setOpenArchive] = useState(false);
  const [archived, setArchived] = useState([]);
  const [openInit, setOpenInit] = useState(false);
  const [openAdjust, setOpenAdjust] = useState(false);
  const [openSetor, setOpenSetor] = useState(false);
  const [openManual, setOpenManual] = useState(false);
  const [initForm, setInitForm] = useState({ cash: "", bank: "" });
  const [adjForm, setAdjForm] = useState({ account: "cash", target: "", note: "" });
  const [setorForm, setSetorForm] = useState({ id: null, date: new Date().toISOString().slice(0, 10), amount: "", note: "" });
  const [mForm, setMForm] = useState({ id: null, account: "cash", direction: "in", date: new Date().toISOString().slice(0, 10), description: "", amount: "" });
  const [resetText, setResetText] = useState("");

  const loadSummary = () => api.get("/finance/summary").then((r) => setSum(r.data));
  const loadBalances = () => api.get("/finance/balances").then((r) => setBal(r.data));
  const loadManual = () => api.get("/finance/manual-moves", { params: { month } }).then((r) => setManual(r.data));
  const loadSetors = () => api.get("/finance/setor-tunai").then((r) => setSetors(r.data));
  useEffect(() => { loadSummary(); loadBalances(); loadSetors(); }, []);
  useEffect(() => { loadManual(); }, [month]);

  const refreshAll = () => { loadSummary(); loadBalances(); loadManual(); loadSetors(); };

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

  // ---- Setor tunai (create / edit / delete) ----
  const openNewSetor = () => { setSetorForm({ id: null, date: new Date().toISOString().slice(0, 10), amount: "", note: "" }); setOpenSetor(true); };
  const openEditSetor = (s) => { setSetorForm({ id: s.id, date: s.date || new Date().toISOString().slice(0, 10), amount: String(Math.round(s.amount || 0)), note: s.note || "" }); setOpenSetor(true); };
  const saveSetor = async () => {
    if (!setorForm.amount || Number(setorForm.amount) <= 0) return toast.error("Nominal harus lebih dari 0");
    try {
      if (setorForm.id) { await api.put(`/finance/setor-tunai/${setorForm.id}`, { amount: Number(setorForm.amount), date: setorForm.date, note: setorForm.note }); toast.success("Setor tunai diperbarui"); }
      else { await api.post("/finance/setor-tunai", { amount: Number(setorForm.amount), date: setorForm.date, note: setorForm.note }); toast.success("Setor tunai berhasil — Cash berkurang, Rekening bertambah"); }
      setOpenSetor(false); refreshAll();
    } catch (e) { toast.error(apiErr(e)); }
  };
  const delSetor = async (id) => {
    if (!window.confirm("Hapus setor tunai ini? Saldo Cash & Rekening akan dikembalikan.")) return;
    try { await api.delete(`/finance/setor-tunai/${id}`); toast.success("Dihapus & saldo dikembalikan"); refreshAll(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  // ---- Manual money in/out (create / edit / delete) ----
  const openNewManual = () => { setMForm({ id: null, account: "cash", direction: "in", date: new Date().toISOString().slice(0, 10), description: "", amount: "" }); setOpenManual(true); };
  const openEditManual = (m) => { setMForm({ id: m.ref, account: m.account, direction: m.direction, date: m.date || new Date().toISOString().slice(0, 10), description: m.description || "", amount: String(Math.round(m.amount || 0)) }); setOpenManual(true); };
  const saveManual = async () => {
    if (!mForm.amount || Number(mForm.amount) <= 0) return toast.error("Nominal harus lebih dari 0");
    const payload = { account: mForm.account, direction: mForm.direction, amount: Number(mForm.amount), date: mForm.date, description: mForm.description };
    try {
      if (mForm.id) { await api.put(`/finance/manual-moves/${mForm.id}`, payload); toast.success("Catatan diperbarui"); }
      else { await api.post("/finance/manual-moves", payload); toast.success(mForm.direction === "in" ? "Uang masuk dicatat & saldo bertambah" : "Uang keluar dicatat & saldo berkurang"); }
      setOpenManual(false); refreshAll();
    } catch (e) { toast.error(apiErr(e)); }
  };
  const delManual = async (ref) => {
    if (!window.confirm("Hapus catatan ini? Saldo akan dikembalikan.")) return;
    try { await api.delete(`/finance/manual-moves/${ref}`); toast.success("Dihapus & saldo dikembalikan"); refreshAll(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  const doReset = async () => {
    if (resetText !== "RESET") return toast.error('Ketik "RESET" untuk konfirmasi');
    try {
      await api.post("/admin/reset-data");
      toast.success("Semua data transaksi & stok telah direset");
      setOpenReset(false); setResetText(""); refreshAll();
    } catch (e) { toast.error(apiErr(e)); }
  };
  const cleanupDupes = async () => {
    if (!window.confirm("Bersihkan closing duplikat (cabang + tanggal + akun sama)? Duplikat akan DIARSIPKAN (bisa di-restore), bukan dihapus permanen. Hanya catatan terbaru yang tetap aktif.")) return;
    try { const r = await api.post("/admin/cleanup-duplicate-closings"); toast.success(`${r.data.archived} closing duplikat diarsipkan (bisa di-restore)`); refreshAll(); }
    catch (e) { toast.error(apiErr(e)); }
  };
  const loadArchived = () => api.get("/admin/archived-closings").then((r) => setArchived(r.data));
  const openArchiveDialog = () => { loadArchived(); setOpenArchive(true); };
  const restoreClosing = async (aid) => {
    try { await api.post(`/admin/archived-closings/${aid}/restore`); toast.success("Closing dipulihkan & saldo dikembalikan"); loadArchived(); refreshAll(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  if (!sum) return <div className="text-muted-foreground">Memuat…</div>;

  return (
    <div>
      <PageHeader title="Saldo & Arus Kas" subtitle="Posisi uang nyata: Saldo Cash & Rekening. Otomatis bergerak dari closing, penjualan langsung, OPEX, pembayaran PO, setor tunai & catatan manual." />

      <div className="mb-8" data-testid="balance-tracking-section">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
          <h2 className="font-head text-lg font-bold flex items-center gap-2"><Wallet size={20} weight="bold" className="text-primary" /> Saldo Cash & Rekening</h2>
          {bal?.activated ? (
            <div className="flex gap-2 flex-wrap">
              <button data-testid="setor-tunai-btn" onClick={openNewSetor} className="h-9 px-3 rounded-md border border-border font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 transition-colors"><ArrowsLeftRight size={16} weight="bold" /> Setor Tunai</button>
              <button data-testid="add-manual-btn" onClick={openNewManual} className="h-9 px-3 rounded-md border border-border font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 transition-colors"><Plus size={16} weight="bold" /> Uang Masuk/Keluar</button>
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
            Pelacakan saldo Cash & Rekening belum aktif. Klik <b>Aktifkan Pelacakan Saldo</b> untuk mengatur saldo awal. Setelah aktif, closing cabang (Cash→Cash, QRIS→Rekening), penjualan langsung, OPEX, pembayaran PO, setor tunai & catatan manual otomatis tercatat.
          </div>
        )}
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
          <div className="text-sm">Sisa hutang ke supplier (belum lunas): <b className="text-amber-700">{rp(sum.outstanding_supplier)}</b> — nominal ini belum terpotong dari saldo sampai dibayar.</div>
        </div>
      )}

      {/* Manual money in/out */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-head text-lg font-bold">Uang Masuk / Keluar Manual</h2>
        <input data-testid="manual-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
      </div>
      <div className="bg-white border border-border rounded-md overflow-x-auto mb-8">
        <table className="w-full text-sm min-w-[620px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider"><tr><th className="text-left px-4 py-3">Tanggal</th><th className="text-left px-4 py-3">Akun</th><th className="text-left px-4 py-3">Tipe</th><th className="text-left px-4 py-3">Keterangan</th><th className="text-right px-4 py-3">Nominal</th><th className="px-4 py-3"></th></tr></thead>
          <tbody>
            {manual.map((m) => (
              <tr key={m.ref} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`manual-row-${m.ref}`}>
                <td className="px-4 py-3 tabular-nums whitespace-nowrap">{m.date}</td>
                <td className="px-4 py-3"><span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${m.account === "cash" ? "bg-green-50 text-green-700" : "bg-blue-50 text-blue-700"}`}>{m.account === "cash" ? "Cash" : "Rekening"}</span></td>
                <td className="px-4 py-3"><span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${m.direction === "in" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>{m.direction === "in" ? "Masuk" : "Keluar"}</span></td>
                <td className="px-4 py-3">{m.description || "-"}</td>
                <td className={`px-4 py-3 text-right tabular-nums font-semibold whitespace-nowrap ${m.direction === "in" ? "text-green-700" : "text-red-600"}`}>{m.direction === "in" ? "+" : "−"}{rp(m.amount)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button data-testid={`edit-manual-${m.ref}`} onClick={() => openEditManual(m)} className="text-slate-500 hover:bg-slate-100 rounded p-1.5 inline-flex mr-1"><PencilSimple size={16} /></button>
                  <button data-testid={`del-manual-${m.ref}`} onClick={() => delManual(m.ref)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button>
                </td>
              </tr>
            ))}
            {manual.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">Belum ada catatan uang masuk/keluar manual bulan ini.</td></tr>}
          </tbody>
        </table>
      </div>

      {/* Setor tunai history */}
      <h2 className="font-head text-lg font-bold mb-3">Riwayat Setor Tunai (Cash → Rekening)</h2>
      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[520px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider"><tr><th className="text-left px-4 py-3">Tanggal</th><th className="text-left px-4 py-3">Keterangan</th><th className="text-right px-4 py-3">Nominal</th><th className="px-4 py-3"></th></tr></thead>
          <tbody>
            {setors.map((s) => (
              <tr key={s.id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`setor-row-${s.id}`}>
                <td className="px-4 py-3 tabular-nums whitespace-nowrap">{s.date}</td>
                <td className="px-4 py-3">{s.note || "-"}</td>
                <td className="px-4 py-3 text-right tabular-nums font-semibold text-blue-700 whitespace-nowrap">{rp(s.amount)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button data-testid={`edit-setor-${s.id}`} onClick={() => openEditSetor(s)} className="text-slate-500 hover:bg-slate-100 rounded p-1.5 inline-flex mr-1"><PencilSimple size={16} /></button>
                  <button data-testid={`del-setor-${s.id}`} onClick={() => delSetor(s.id)} className="text-red-600 hover:bg-red-50 rounded p-1.5 inline-flex"><Trash size={16} /></button>
                </td>
              </tr>
            ))}
            {setors.length === 0 && <tr><td colSpan={4} className="px-4 py-10 text-center text-muted-foreground">Belum ada setor tunai.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="mt-10 border border-red-200 rounded-md p-5 bg-red-50/40">
        <h2 className="font-head text-base font-bold text-red-700 flex items-center gap-2"><Warning size={18} weight="fill" /> Zona Berbahaya</h2>
        <p className="text-sm text-muted-foreground mt-1 mb-3">Bersihkan closing duplikat (diarsipkan, bisa di-restore), atau reset semua data transaksi & stok. Produk/SKU, user, dan cabang tetap aman.</p>
        <div className="flex flex-wrap gap-2">
          <button data-testid="cleanup-dupes-btn" onClick={cleanupDupes} className="h-10 px-4 rounded-md border border-amber-400 text-amber-700 font-semibold hover:bg-amber-50 transition-colors">Bersihkan Closing Duplikat</button>
          <button data-testid="archive-closings-btn" onClick={openArchiveDialog} className="h-10 px-4 rounded-md border border-border font-semibold hover:bg-slate-50 transition-colors">Arsip Closing</button>
          <button data-testid="reset-data-btn" onClick={() => setOpenReset(true)} className="h-10 px-4 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors">Reset All Data</button>
        </div>
      </div>

      {/* Manual in/out dialog */}
      <Dialog open={openManual} onOpenChange={setOpenManual}>
        <DialogContent>
          <DialogHeader><DialogTitle>{mForm.id ? "Edit Catatan Manual" : "Uang Masuk / Keluar Manual"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="text-sm font-medium">Tipe</label>
              <div className="mt-1 flex gap-2">
                <button type="button" data-testid="manual-dir-in" onClick={() => setMForm({ ...mForm, direction: "in" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${mForm.direction === "in" ? "bg-green-600 text-white border-green-600" : "border-border hover:bg-slate-50"}`}>Masuk</button>
                <button type="button" data-testid="manual-dir-out" onClick={() => setMForm({ ...mForm, direction: "out" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${mForm.direction === "out" ? "bg-red-600 text-white border-red-600" : "border-border hover:bg-slate-50"}`}>Keluar</button>
              </div>
            </div>
            <div>
              <label className="text-sm font-medium">Akun</label>
              <div className="mt-1 flex gap-2">
                <button type="button" data-testid="manual-acct-cash" onClick={() => setMForm({ ...mForm, account: "cash" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${mForm.account === "cash" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Cash</button>
                <button type="button" data-testid="manual-acct-bank" onClick={() => setMForm({ ...mForm, account: "bank" })} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${mForm.account === "bank" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Rekening</button>
              </div>
            </div>
            <div><label className="text-sm font-medium">Tanggal</label><input data-testid="manual-date" type="date" value={mForm.date} onChange={(e) => setMForm({ ...mForm, date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Keterangan</label><input data-testid="manual-desc" value={mForm.description} onChange={(e) => setMForm({ ...mForm, description: e.target.value })} placeholder="cth: Setoran modal, tarik tunai pribadi" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Nominal (Rp)</label><MoneyInput data-testid="manual-amount" value={mForm.amount} onChange={(v) => setMForm({ ...mForm, amount: v })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-manual-btn" onClick={saveManual} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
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
          <DialogHeader><DialogTitle>{setorForm.id ? "Edit Setor Tunai" : "Setor Tunai (Cash → Rekening)"}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Memindahkan uang tunai ke rekening bank. Saldo Cash berkurang, saldo Rekening bertambah dengan nominal yang sama.</p>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Tanggal</label><input data-testid="setor-date-input" type="date" value={setorForm.date} onChange={(e) => setSetorForm({ ...setorForm, date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Nominal Setor (Rp)</label><MoneyInput data-testid="setor-amount-input" value={setorForm.amount} onChange={(v) => setSetorForm({ ...setorForm, amount: v })} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Catatan (opsional)</label><input data-testid="setor-note-input" value={setorForm.note} onChange={(e) => setSetorForm({ ...setorForm, note: e.target.value })} placeholder="cth: setor ke BCA" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="save-setor-btn" onClick={saveSetor} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">{setorForm.id ? "Simpan" : "Setor"}</button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Arsip Closing */}
      <Dialog open={openArchive} onOpenChange={setOpenArchive}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Arsip Closing</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Closing yang diarsipkan dari pembersihan duplikat. Klik <b>Pulihkan</b> untuk mengaktifkan kembali (saldo ikut dikembalikan).</p>
          <div className="max-h-[55vh] overflow-y-auto -mx-2 px-2">
            {archived.length === 0 ? (
              <div className="py-10 text-center text-muted-foreground text-sm">Belum ada closing yang diarsipkan.</div>
            ) : (
              <div className="space-y-2">
                {archived.map((a) => (
                  <div key={a.id} className="border border-border rounded-md p-3 flex items-center justify-between gap-3 flex-wrap" data-testid={`archived-row-${a.id}`}>
                    <div className="text-sm">
                      <div className="font-semibold">{a.branch_name || a.branch_id} — {a.date}</div>
                      <div className="text-muted-foreground text-xs">Oleh {a.created_by || "-"} • Cash {rp(a.total_cash || 0)} • QRIS {rp(a.total_qris || 0)}</div>
                      <div className="text-muted-foreground text-[11px] mt-0.5">Diarsipkan {a.archived_at ? new Date(a.archived_at).toLocaleString("id-ID") : "-"} • {a.archive_reason || ""}</div>
                    </div>
                    <button data-testid={`restore-closing-${a.id}`} onClick={() => restoreClosing(a.id)} className="h-9 px-3 rounded-md bg-primary text-white font-semibold text-sm hover:bg-[hsl(352,72%,38%)] transition-colors">Pulihkan</button>
                  </div>
                ))}
              </div>
            )}
          </div>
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
