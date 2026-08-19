import { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatusBadge, rp } from "@/components/ui-kit";
import { Plus, Sun, CaretRight, Trash } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { toast } from "sonner";

export default function RestokPage() {
  const { isWarehouse, user } = useAuth();
  const nav = useNavigate();
  const [list, setList] = useState([]);
  const [filter, setFilter] = useState("");
  const [branches, setBranches] = useState([]);
  const [open, setOpen] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [prefill, setPrefill] = useState(null);
  const [qty, setQty] = useState({});
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dateFilter, setDateFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const loadedRef = useRef(false);

  const draftKey = user && user.id ? `restock_draft_${user.id}` : null;

  const load = () => api.get("/restocks", { params: filter ? { status: filter } : {} }).then((r) => setList(r.data));
  useEffect(() => { load(); }, [filter]);
  // Selalu muat daftar cabang (tidak digantung pada timing isWarehouse)
  useEffect(() => { api.get("/branches").then((r) => setBranches(r.data)).catch(() => {}); }, []);

  const fetchPrefill = async (bid) => {
    try { const r = await api.get(`/restocks/prefill/${bid}`); setPrefill(r.data); }
    catch (e) { toast.error(apiErr(e)); }
  };

  // Muat draft yang tersimpan (agar tidak reset saat admin keluar-masuk aplikasi)
  useEffect(() => {
    if (!draftKey) return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const d = JSON.parse(raw);
        if (d.branchId) { setBranchId(d.branchId); fetchPrefill(d.branchId); }
        if (d.note != null) setNote(d.note);
        if (d.qty) setQty(d.qty);
      }
    } catch (e) { /* draft rusak, abaikan */ }
    loadedRef.current = true;
  }, [draftKey]);

  // Auto-save draft
  useEffect(() => {
    if (!draftKey || !loadedRef.current) return;
    const hasData = branchId || (note && note.length) || Object.values(qty).some((v) => v !== "" && v != null && Number(v) > 0);
    if (hasData) localStorage.setItem(draftKey, JSON.stringify({ branchId, note, qty }));
    else localStorage.removeItem(draftKey);
  }, [branchId, note, qty, draftKey]);

  const openNew = () => { setSearch(""); setPriceFilter(""); setOnlyFilled(false); setOpen(true); };

  const pickBranch = async (bid) => {
    setBranchId(bid); setPrefill(null); setQty({});
    if (!bid) return;
    await fetchPrefill(bid);
  };

  const clearForm = () => {
    setBranchId(""); setPrefill(null); setQty({}); setNote("");
    if (draftKey) localStorage.removeItem(draftKey);
    toast.success("Form dibersihkan");
  };

  const submit = async () => {
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, shipped_qty: Number(v) }));
    if (!branchId) return toast.error("Pilih cabang dulu");
    if (items.length === 0) return toast.error("Isi minimal 1 Qty Kirim");
    setSaving(true);
    try {
      await api.post("/restocks", { branch_id: branchId, note, items });
      toast.success("Restok disiapkan. Menunggu konfirmasi terima dari cabang.");
      if (draftKey) localStorage.removeItem(draftKey);
      setBranchId(""); setPrefill(null); setQty({}); setNote("");
      setOpen(false); load();
    } catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  const visibleList = list.filter((r) =>
    (!dateFilter || (r.created_at || "").slice(0, 10) === dateFilter) &&
    (!branchFilter || r.branch_id === branchFilter));

  const filters = [["", "Semua"], ["prepared", "Disiapkan"], ["disputed", "Perlu Adjust"], ["completed", "Selesai"]];
  const rows = (prefill?.products || [])
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase())
      && (priceFilter === "" || (p.price || 0) === Number(priceFilter))
      && (!onlyFilled || Number(qty[p.product_id] || 0) > 0));

  return (
    <div>
      <PageHeader title="Restok Pagi" subtitle={isWarehouse ? "Siapkan stok pajangan untuk cabang. Stok gudang & cabang baru berubah saat cabang konfirmasi terima (besok pagi)." : "Konfirmasi barang restok pagi yang sudah disiapkan gudang."}
        action={isWarehouse && <button data-testid="new-restock-btn" onClick={openNew} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Siapkan Restok</button>} />

      <div className="flex flex-wrap gap-2 mb-4">
        {filters.map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} data-testid={`restock-filter-${v || "all"}`} className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${filter === v ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>{l}</button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <input type="date" data-testid="restock-date-filter" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
        {isWarehouse && (
          <select data-testid="restock-branch-filter" value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white text-sm focus:ring-2 focus:ring-primary focus:outline-none">
            <option value="">Semua Cabang</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        {(dateFilter || branchFilter) && <button data-testid="restock-clear-filter" onClick={() => { setDateFilter(""); setBranchFilter(""); }} className="h-9 px-3 rounded-md text-sm text-primary font-medium hover:bg-slate-50">Reset</button>}
      </div>

      <div className="space-y-3">
        {visibleList.map((r) => (
          <button key={r.id} onClick={() => nav(`/restock/${r.id}`)} data-testid={`restock-${r.id}`} className="w-full text-left bg-white border border-border rounded-md p-4 hover:shadow-sm hover:-translate-y-[1px] transition-transform flex items-center gap-4">
            <span className="h-10 w-10 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><Sun size={20} weight="bold" /></span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold">{r.branch_name}</span><StatusBadge status={r.status} /></div>
              <div className="text-xs text-muted-foreground mt-0.5">{r.items.length} barang • disiapkan {r.created_by} • {new Date(r.created_at).toLocaleString("id-ID")}</div>
            </div>
            <CaretRight size={18} className="text-muted-foreground shrink-0" />
          </button>
        ))}
        {list.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada restok.</div>}
        {list.length > 0 && visibleList.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Tidak ada restok pada filter ini.</div>}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl w-[95vw] grid-cols-[minmax(0,1fr)]">
          <DialogHeader><DialogTitle>Siapkan Restok Pagi</DialogTitle></DialogHeader>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label className="text-sm font-medium">Cabang Tujuan</label>
              <select data-testid="restock-branch-select" value={branchId} onChange={(e) => pickBranch(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                <option value="">-- Pilih Cabang --</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div><label className="text-sm font-medium">Catatan (opsional)</label><input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>

          {prefill && (
            <>
              <div className="flex flex-wrap gap-2 items-center">
                <input data-testid="restock-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari produk..." className="flex-1 min-w-[140px] h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                <select data-testid="restock-price-filter" value={priceFilter} onChange={(e) => setPriceFilter(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                  <option value="">Semua Harga</option>
                  {[...new Set((prefill?.products || []).map((p) => p.price || 0))].sort((a, b) => a - b).map((pr) => <option key={pr} value={pr}>{rp(pr)}</option>)}
                </select>
                <label className="flex items-center gap-1.5 text-sm cursor-pointer whitespace-nowrap"><input data-testid="restock-only-filled" type="checkbox" checked={onlyFilled} onChange={(e) => setOnlyFilled(e.target.checked)} /> Hanya yang diisi</label>
              </div>
              <p className="text-xs text-muted-foreground">Sisa stok semalam diambil dari closing terakhir cabang{prefill.last_closing_date ? ` (${prefill.last_closing_date})` : " (belum ada closing)"}. Data isian tersimpan otomatis di perangkat ini.</p>
              <div className="max-h-80 overflow-y-auto border border-border rounded-md">
                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk (Sisa Semalam)</span><span className="w-20 text-right">Qty Kirim</span></div>
                {rows.map((p) => (
                  <div key={p.product_id} className="flex items-center gap-2 px-3 py-2 border-t border-border">
                    <div className="flex-1 min-w-0"><div className="font-medium leading-tight break-words">{p.name}</div><div className="text-xs text-muted-foreground">{rp(p.price)} · Sisa semalam: {p.last_closing_qty}</div></div>
                    <input data-testid={`restock-qty-${p.product_id}`} type="number" min="0" value={qty[p.product_id] || ""} onChange={(e) => setQty({ ...qty, [p.product_id]: e.target.value })} className="w-20 shrink-0 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                  </div>
                ))}
                {rows.length === 0 && <div className="px-3 py-8 text-center text-muted-foreground">Tidak ada produk sesuai filter.</div>}
              </div>
            </>
          )}
          <DialogFooter className="flex items-center justify-between sm:justify-between gap-2">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button data-testid="restock-clear-form-btn" className="h-10 px-3 rounded-md border border-red-200 text-red-600 text-sm font-medium flex items-center gap-1.5 hover:bg-red-50 transition-colors"><Trash size={15} weight="bold" /> Bersihkan Form</button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Bersihkan Form?</AlertDialogTitle>
                  <AlertDialogDescription>Apakah Anda yakin ingin menghapus semua data yang sudah diisi?</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel data-testid="restock-clear-cancel">Batal</AlertDialogCancel>
                  <AlertDialogAction data-testid="restock-clear-confirm" onClick={clearForm} className="bg-red-600 hover:bg-red-700">Ya, Hapus</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <button data-testid="submit-restock-btn" onClick={submit} disabled={saving || !prefill} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Menyimpan..." : "Simpan & Siapkan"}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
