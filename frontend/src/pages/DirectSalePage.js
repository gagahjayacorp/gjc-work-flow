import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { Plus, Trash, ShoppingBag, CaretDown, PencilSimple } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { DirectSalePaymentDialog } from "@/components/DirectSalePaymentDialog";

const METHODS = [["cash", "Cash"], ["transfer", "Transfer"], ["tempo", "Tempo"]];
const METHOD_LABEL = { cash: "Langsung (Cash)", transfer: "Langsung (Transfer)", tempo: "Tempo" };

export default function DirectSalePage() {
  const { isOwner } = useAuth();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [list, setList] = useState([]);
  const [products, setProducts] = useState([]);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [qty, setQty] = useState({});
  const [search, setSearch] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [disc, setDisc] = useState({});
  const [payMethod, setPayMethod] = useState("cash");
  const [expanded, setExpanded] = useState({});
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState(null);
  const [buyer, setBuyer] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [paySale, setPaySale] = useState(null);

  const load = () => api.get("/direct-sales", { params: { month } }).then((r) => setList(r.data));
  useEffect(() => { load(); }, [month]);
  useEffect(() => { api.get("/products").then((r) => setProducts(r.data)); }, []);

  const openNew = () => { setEditId(null); setQty({}); setDisc({}); setNote(""); setPayMethod("cash"); setBuyer(""); setDueDate(""); setDate(new Date().toISOString().slice(0, 10)); setSearch(""); setPriceFilter(""); setOpen(true); };
  const openEdit = (s) => {
    const q = {}; const d = {};
    s.items.forEach((it) => { q[it.product_id] = String(it.qty); if (it.disc) d[it.product_id] = String(Math.round(it.disc)); });
    setEditId(s.id); setQty(q); setDisc(d); setNote(s.note || ""); setPayMethod(s.payment_method || "cash"); setBuyer(s.buyer_name || ""); setDueDate(s.due_date || ""); setDate(s.date || new Date().toISOString().slice(0, 10)); setSearch(""); setPriceFilter(""); setOpen(true);
  };
  const netPrice = (p) => Math.max(0, (p?.price || 0) - (Number(disc[p?.id]) || 0));
  const badDisc = products.some((p) => Number(qty[p.id]) > 0 && (Number(disc[p.id]) || 0) > (p.price || 0));
  const subtotal = Object.entries(qty).reduce((a, [id, v]) => a + (Number(v) || 0) * netPrice(products.find((x) => x.id === id)), 0);

  const submit = async () => {
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, qty: Number(v), disc: Number(disc[product_id]) || 0 }));
    if (items.length === 0) return toast.error("Isi minimal 1 barang dengan qty");
    if (badDisc) return toast.error("Disc/pcs tidak boleh melebihi harga jual");
    if (payMethod === "tempo" && !buyer.trim()) return toast.error("Nama pembeli wajib diisi untuk penjualan Tempo");
    setSaving(true);
    try {
      const payload = { date, note, payment_method: payMethod, buyer_name: buyer, due_date: payMethod === "tempo" ? (dueDate || null) : null, items };
      if (editId) { await api.put(`/direct-sales/${editId}`, payload); toast.success("Penjualan diperbarui & saldo/stok disesuaikan"); }
      else { await api.post("/direct-sales", payload); toast.success(payMethod === "tempo" ? "Penjualan Tempo dicatat sebagai piutang" : payMethod === "transfer" ? "Penjualan dicatat, masuk ke saldo Rekening" : "Penjualan dicatat, masuk ke saldo Cash"); }
      setOpen(false); load();
    } catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  const del = async (s) => {
    if (!window.confirm("Hapus penjualan ini? Stok gudang akan dikembalikan.")) return;
    try { await api.delete(`/direct-sales/${s.id}`); toast.success("Dihapus & stok dikembalikan"); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  const rows = products
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase()) && (priceFilter === "" || (p.price || 0) === Number(priceFilter)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const monthTotal = list.reduce((a, b) => a + (b.total || 0), 0);
  const monthReceivable = list.filter((s) => s.payment_method === "tempo").reduce((a, s) => a + Math.max(0, (s.total || 0) - (s.paid_amount || 0)), 0);
  const isPaid = (s) => s.payment_method !== "tempo" || s.payment_status === "paid";

  return (
    <div>
      <PageHeader title="Penjualan Langsung Gudang" subtitle="Catat penjualan barang langsung dari gudang pusat. Stok gudang otomatis berkurang & uang masuk ke Saldo Cash/Rekening sesuai metode pembayaran." action={
        <button data-testid="new-direct-sale-btn" onClick={openNew} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Penjualan Baru</button>
      } />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <input data-testid="direct-sale-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        <div className="flex flex-wrap gap-2">
          <div className="bg-white border border-border rounded-md px-4 py-2 text-sm">Total bulan ini: <b className="tabular-nums text-green-700">{rp(monthTotal)}</b></div>
          <div className="bg-white border border-border rounded-md px-4 py-2 text-sm" data-testid="ds-month-receivable">Piutang belum lunas: <b className="tabular-nums text-amber-700">{rp(monthReceivable)}</b></div>
        </div>
      </div>

      <div className="space-y-3">
        {list.map((s) => (
          <div key={s.id} className="bg-white border border-border rounded-md" data-testid={`direct-sale-${s.id}`}>
            <div className="p-4 flex items-center gap-3 flex-wrap">
              <span className="h-10 w-10 rounded-md bg-green-50 text-green-700 flex items-center justify-center shrink-0"><ShoppingBag size={20} weight="bold" /></span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                  <span data-testid={`ds-status-${s.id}`} className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${isPaid(s) ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>{isPaid(s) ? "Lunas" : "Belum Lunas"}</span>
                  <span className="text-xs text-slate-600 font-medium">{METHOD_LABEL[s.payment_method] || "Langsung (Cash)"}{s.buyer_name ? ` • ${s.buyer_name}` : ""}{s.payment_method === "tempo" && !isPaid(s) ? ` • sisa ${rp((s.total || 0) - (s.paid_amount || 0))}` : ""}{s.due_date && !isPaid(s) ? ` • jatuh tempo ${s.due_date}` : ""}</span>
                </div>
                <div className="font-semibold">{rp(s.total)} <span className="text-xs text-muted-foreground font-normal">• {s.items.length} barang • {s.date}{s.discount ? ` • diskon ${rp(s.discount)}` : ""} • oleh {s.created_by}{s.note ? ` • "${s.note}"` : ""}</span></div>
              </div>
              <button onClick={() => setExpanded({ ...expanded, [s.id]: !expanded[s.id] })} className="text-sm text-primary font-semibold flex items-center gap-1" data-testid={`toggle-direct-sale-${s.id}`}>Detail <CaretDown size={14} className={expanded[s.id] ? "rotate-180 transition-transform" : "transition-transform"} /></button>
              {isOwner && !isPaid(s) && <button data-testid={`ds-pay-btn-${s.id}`} onClick={() => setPaySale(s)} className="h-8 px-3 rounded-md bg-amber-500 text-white text-sm font-semibold hover:bg-amber-600 transition-colors">Input Pembayaran</button>}
              {isOwner && <button data-testid={`edit-direct-sale-${s.id}`} onClick={() => openEdit(s)} className="text-slate-500 hover:bg-slate-100 rounded p-1.5"><PencilSimple size={16} /></button>}
              {isOwner && <button data-testid={`del-direct-sale-${s.id}`} onClick={() => del(s)} className="text-red-600 hover:bg-red-50 rounded p-1.5"><Trash size={16} /></button>}
            </div>
            {expanded[s.id] && (
              <div className="border-t border-border">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[560px]" data-testid={`ds-detail-table-${s.id}`}>
                    <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider"><tr><th className="text-left px-4 py-2">Nama Item</th><th className="text-right px-3 py-2">Harga/pcs</th><th className="text-right px-3 py-2">Disc/pcs</th><th className="text-right px-3 py-2">Harga Jual/pcs</th><th className="text-right px-3 py-2">Qty</th><th className="text-right px-4 py-2">Total</th></tr></thead>
                    <tbody>
                      {s.items.map((it) => {
                        const d = it.disc || 0;
                        const net = it.net_price ?? (it.price - d);
                        return (
                          <tr key={it.product_id} className="border-t border-border" data-testid={`ds-detail-row-${s.id}-${it.product_id}`}>
                            <td className="px-4 py-2 font-medium">{it.name}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{rp(it.price)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-red-600">{d ? rp(d) : "-"}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{rp(net)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{it.qty}</td>
                            <td className="px-4 py-2 text-right tabular-nums font-semibold text-green-700">{rp(net * it.qty)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-300">
                      <tr><td className="px-4 py-2" colSpan={5}>TOTAL</td><td className="px-4 py-2 text-right tabular-nums text-green-700" data-testid={`ds-detail-total-${s.id}`}>{rp(s.items.reduce((a, it) => a + (it.net_price ?? (it.price - (it.disc || 0))) * it.qty, 0) - (s.discount || 0))}</td></tr>
                    </tfoot>
                  </table>
                </div>
                {s.discount ? <div className="px-4 py-2 border-t border-border text-xs text-muted-foreground text-right">Diskon transaksi (data lama): −{rp(s.discount)}</div> : null}
                {(s.payments || []).length > 0 && (
                  <div className="px-4 py-2 border-t border-border bg-slate-50 text-xs space-y-1" data-testid={`ds-payments-${s.id}`}>
                    <div className="font-semibold text-slate-600">Riwayat Pembayaran</div>
                    {s.payments.map((p) => <div key={p.id} className="flex justify-between gap-2"><span>{p.date} • {p.account === "transfer" ? "Transfer" : "Cash"} • oleh {p.by}{p.note ? ` • ${p.note}` : ""}</span><b className="tabular-nums text-green-700">{rp(p.amount)}</b></div>)}
                    {!isPaid(s) && <div data-testid={`ds-remaining-${s.id}`} className="flex justify-between gap-2 pt-1 mt-1 border-t border-border font-semibold text-amber-700"><span>Sisa Pelunasan:</span><span className="tabular-nums">{rp(Math.max(0, (s.total || 0) - (s.payments || []).reduce((a, p) => a + (p.amount || 0), 0)))}</span></div>}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {list.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada penjualan langsung bulan ini.</div>}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl w-[95vw] grid-cols-[minmax(0,1fr)] max-h-[92vh] overflow-y-auto" data-testid="direct-sale-dialog">
          <DialogHeader><DialogTitle>{editId ? "Edit Penjualan Langsung" : "Penjualan Langsung Baru"}</DialogTitle></DialogHeader>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label className="text-sm font-medium">Tanggal</label><input data-testid="direct-sale-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Catatan (opsional)</label><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="cth: Jual ke reseller" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <div>
            <label className="text-sm font-medium">Metode Pembayaran</label>
            <div className="mt-1 flex gap-2">
              {METHODS.map(([v, l]) => (
                <button key={v} type="button" data-testid={`ds-method-${v}`} onClick={() => setPayMethod(v)} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${payMethod === v ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>{v === "tempo" ? l : `Langsung ${l}`}</button>
              ))}
            </div>
            {payMethod === "tempo" && (
              <div className="grid sm:grid-cols-2 gap-3 mt-3">
                <div><label className="text-sm font-medium">Nama Pembeli *</label><input data-testid="ds-buyer-name" value={buyer} onChange={(e) => setBuyer(e.target.value)} placeholder="cth: Toko Maju" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Jatuh Tempo (opsional)</label><input data-testid="ds-due-date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div className="sm:col-span-2 text-xs text-muted-foreground">Saldo belum bertambah. Penjualan tercatat sebagai piutang sampai Owner input pembayaran.</div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <input data-testid="direct-sale-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari produk..." className="flex-1 min-w-[140px] h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
            <select data-testid="direct-sale-price-filter" value={priceFilter} onChange={(e) => setPriceFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
              <option value="">Semua Harga</option>
              {[...new Set(products.map((p) => p.price || 0))].sort((a, b) => a - b).map((pr) => <option key={pr} value={pr}>{rp(pr)}</option>)}
            </select>
          </div>
          <div className="max-h-[40vh] overflow-y-auto border border-border rounded-md">
            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk</span><span className="w-20 text-right">Qty Jual</span><span className="w-24 text-right">Disc/pcs</span><span className="hidden sm:block w-24 text-right">Total</span></div>
            {rows.map((p) => {
              const q = Number(qty[p.id]) || 0;
              const bad = (Number(disc[p.id]) || 0) > (p.price || 0);
              return (
                <div key={p.id} className="flex items-center gap-2 px-3 py-2 border-t border-border">
                  <div className="flex-1 min-w-0"><div className="font-medium leading-tight break-words">{p.name}</div><div className="text-xs text-muted-foreground">{rp(p.price)}{Number(disc[p.id]) > 0 ? ` → ${rp(netPrice(p))}` : ""}<span className="sm:hidden">{q > 0 ? ` • ${rp(q * netPrice(p))}` : ""}</span></div></div>
                  <input data-testid={`direct-sale-qty-${p.id}`} type="number" min="0" value={qty[p.id] || ""} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} className="w-20 shrink-0 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                  <div className={`w-24 shrink-0 h-8 flex items-center rounded border focus-within:ring-2 focus-within:ring-primary ${bad ? "border-red-400" : "border-input"}`}>
                    <span className="pl-2 text-xs text-muted-foreground select-none">Rp</span>
                    <MoneyInput data-testid={`direct-sale-disc-${p.id}`} value={disc[p.id] || ""} onChange={(v) => setDisc({ ...disc, [p.id]: v })} placeholder="0" className="w-full min-w-0 h-full px-1.5 text-right bg-transparent rounded focus:outline-none" />
                  </div>
                  <span className="hidden sm:block w-24 text-right tabular-nums text-sm font-semibold">{q > 0 ? rp(q * netPrice(p)) : "-"}</span>
                </div>
              );
            })}
          </div>
          <div className="bg-slate-50 rounded-md px-3 py-2 text-sm text-right" data-testid="direct-sale-total">Subtotal (setelah disc): <b className="text-green-700">{rp(subtotal)}</b></div>
          <DialogFooter><button data-testid="submit-direct-sale-btn" onClick={submit} disabled={saving} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Menyimpan..." : (editId ? "Simpan Perubahan" : "Simpan Penjualan")}</button></DialogFooter>
        </DialogContent>
      </Dialog>
      <DirectSalePaymentDialog sale={paySale} onClose={() => setPaySale(null)} onSaved={() => { setPaySale(null); load(); }} />
    </div>
  );
}
