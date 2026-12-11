import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { Plus, FileText, PencilSimple, DownloadSimple, HandCoins, CheckCircle, Truck, Lock, Trash, CaretDown, Package } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const SLOP_PER = 10;

const RECEIPT = {
  open: { label: "Open", cls: "bg-amber-100 text-amber-800" },
  awaiting_confirm: { label: "Menunggu Konfirmasi", cls: "bg-blue-100 text-blue-800" },
  received: { label: "Diterima", cls: "bg-green-100 text-green-800" },
  closed: { label: "Ditutup", cls: "bg-slate-200 text-slate-600" },
};
const PAYMENT = {
  unpaid: { label: "Belum Bayar", cls: "bg-red-100 text-red-700" },
  dp: { label: "DP", cls: "bg-amber-100 text-amber-800" },
  paid: { label: "Lunas", cls: "bg-green-100 text-green-800" },
};

function exportPOExcel(po) {
  const items = (po.items || []).filter((it) => (it.ordered_qty || 0) > 0).sort((a, b) => a.name.localeCompare(b.name));
  if (items.length === 0) return toast.error("PO tidak punya item");
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    [esc("PURCHASE ORDER SUPPLIER")],
    [esc("Tanggal PO"), esc(po.date)],
    [esc("Supplier"), esc(po.supplier || "-")],
    [],
    [esc("No"), esc("Nama Produk"), esc("QTY PO")],
    ...items.map((it, i) => [esc(i + 1), esc(it.name), esc(it.ordered_qty)]),
  ];
  const csv = "\uFEFF" + lines.map((r) => r.join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `PO_${po.supplier || "Supplier"}_${po.date}.csv`; a.click();
  URL.revokeObjectURL(url);
  toast.success("File Excel (CSV) diunduh");
}

export default function PurchaseOrders() {
  const { user } = useAuth();
  const isOwner = user?.role === "owner";
  const [list, setList] = useState([]);
  const [products, setProducts] = useState([]);
  const [wh, setWh] = useState({});
  const [history, setHistory] = useState({ inbounds: [], purchases: [] });
  const [showHistory, setShowHistory] = useState(false);

  // dialogs
  const [poForm, setPoForm] = useState(null); // {id?, supplier, date, note, rows:{pid:{ordered,cost}}}
  const [poSearch, setPoSearch] = useState("");
  const [receiveFor, setReceiveFor] = useState(null); // staff receive
  const [receiveQty, setReceiveQty] = useState({});
  const [confirmFor, setConfirmFor] = useState(null); // owner confirm/correct
  const [confirmMode, setConfirmMode] = useState("confirm");
  const [confirmRows, setConfirmRows] = useState({}); // pid: {qty, cost}
  const [addPid, setAddPid] = useState("");
  const [payFor, setPayFor] = useState(null);
  const [payAmt, setPayAmt] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payEdit, setPayEdit] = useState(null); // {po, pay}
  const [payEditAmt, setPayEditAmt] = useState("");
  const [payEditMethod, setPayEditMethod] = useState("cash");

  const load = () => api.get("/purchase-orders").then((r) => setList(r.data));
  useEffect(() => {
    load();
    if (isOwner) {
      api.get("/products").then((r) => setProducts(r.data));
      api.get("/warehouse/availability").then((r) => setWh(r.data)).catch(() => setWh({}));
      Promise.all([api.get("/inbounds").catch(() => ({ data: [] })), api.get("/finance/purchases").catch(() => ({ data: [] }))])
        .then(([a, b]) => setHistory({ inbounds: a.data, purchases: b.data }));
    }
  }, [isOwner]);

  const costOf = (pid) => (products.find((p) => p.id === pid)?.cost_price || 0);
  const nameOf = (pid) => (products.find((p) => p.id === pid)?.name || "?");

  // ---- Create / Edit PO ----
  const openCreate = () => { setPoForm({ supplier: "", date: new Date().toISOString().slice(0, 10), note: "", rows: {} }); setPoSearch(""); };
  const openEdit = (po) => {
    const rows = {};
    po.items.forEach((it) => { rows[it.product_id] = { ordered: String(it.ordered_qty), cost: String(it.cost_price) }; });
    setPoForm({ id: po.id, supplier: po.supplier, date: po.date, note: po.note || "", rows }); setPoSearch("");
  };
  const savePO = async () => {
    if (!poForm.supplier.trim()) return toast.error("Nama supplier wajib diisi");
    const items = Object.entries(poForm.rows).filter(([, v]) => Number(v.ordered) > 0)
      .map(([product_id, v]) => ({ product_id, ordered_qty: Number(v.ordered), cost_price: v.cost === "" ? costOf(product_id) : Number(v.cost) }));
    if (items.length === 0) return toast.error("Isi minimal 1 item dengan QTY > 0");
    try {
      if (poForm.id) { await api.put(`/purchase-orders/${poForm.id}`, { supplier: poForm.supplier, date: poForm.date, note: poForm.note, items }); toast.success("PO diperbarui"); }
      else { await api.post("/purchase-orders", { supplier: poForm.supplier, date: poForm.date, note: poForm.note, items }); toast.success("PO dibuat"); }
      setPoForm(null); load();
    } catch (e) { toast.error(apiErr(e)); }
  };
  const poEstTotal = poForm ? Object.entries(poForm.rows).reduce((s, [pid, v]) => s + (Number(v.ordered) || 0) * SLOP_PER * (v.cost == null || v.cost === "" ? costOf(pid) : Number(v.cost) || 0), 0) : 0;

  // ---- Staff receive ----
  const openReceive = (po) => {
    const m = {}; po.items.forEach((it) => { const rem = Math.max(0, (it.ordered_qty || 0) - (it.received_qty || 0)); m[it.product_id] = it.pending_qty ? String(it.pending_qty) : (rem ? "" : ""); });
    setReceiveQty(m); setReceiveFor(po);
  };
  const submitReceive = async () => {
    const items = Object.entries(receiveQty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, received_qty: Number(v) }));
    if (items.length === 0) return toast.error("Isi minimal 1 qty barang datang");
    try { await api.post(`/purchase-orders/${receiveFor.id}/receive`, { items }); toast.success("Penerimaan dikirim, menunggu konfirmasi owner"); setReceiveFor(null); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  // ---- Owner confirm / correct ----
  const openConfirm = (po, mode) => {
    const rows = {};
    po.items.forEach((it) => {
      const def = mode === "correct" ? (it.received_qty || 0) : (it.pending_qty > 0 ? it.pending_qty : 0);
      rows[it.product_id] = { qty: String(def), cost: String(it.cost_price || 0), name: it.name, ordered: it.ordered_qty || 0, received: it.received_qty || 0 };
    });
    setConfirmRows(rows); setConfirmMode(mode); setAddPid(""); setConfirmFor(po);
  };
  const addConfirmItem = () => {
    if (!addPid) return;
    if (confirmRows[addPid]) return toast.error("Item sudah ada di daftar");
    setConfirmRows({ ...confirmRows, [addPid]: { qty: "", cost: String(costOf(addPid)), name: nameOf(addPid), ordered: 0, received: 0, isNew: true } });
    setAddPid("");
  };
  const submitConfirm = async () => {
    const items = Object.entries(confirmRows).map(([product_id, v]) => ({ product_id, received_qty: Number(v.qty) || 0, cost_price: Number(v.cost) || 0 }));
    const url = confirmMode === "correct" ? "correct" : "confirm";
    try { await api.post(`/purchase-orders/${confirmFor.id}/${url}`, { items }); toast.success(confirmMode === "correct" ? "PO dikoreksi, stok & harga disesuaikan" : "Penerimaan dikonfirmasi, stok & harga terupdate"); setConfirmFor(null); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  // ---- Pay ----
  const openPay = (po) => { setPayFor(po); setPayAmt(String(Math.round(po.remaining || 0))); setPayMethod("cash"); };
  const doPay = async () => {
    const amt = Number(payAmt);
    if (!amt || amt <= 0) return toast.error("Nominal harus lebih dari 0");
    try { await api.post(`/purchase-orders/${payFor.id}/pay`, { amount: amt, payment_method: payMethod }); toast.success(payMethod === "transfer" ? "Pembayaran dicatat, saldo Rekening terpotong" : "Pembayaran dicatat, saldo Cash terpotong"); setPayFor(null); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };
  const openEditPay = (po, pay) => { setPayEdit({ po, pay }); setPayEditAmt(String(Math.round(pay.amount || 0))); setPayEditMethod(pay.method || "cash"); };
  const doEditPay = async () => {
    const amt = Number(payEditAmt);
    if (!amt || amt <= 0) return toast.error("Nominal harus lebih dari 0");
    try { await api.put(`/purchase-orders/${payEdit.po.id}/pay/${payEdit.pay.id}`, { amount: amt, payment_method: payEditMethod, date: payEdit.pay.date }); toast.success("Pembayaran diperbarui & saldo disesuaikan"); setPayEdit(null); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };
  const delPay = async (po, pay) => {
    if (!window.confirm("Hapus pembayaran ini? Saldo akan dikembalikan.")) return;
    try { await api.delete(`/purchase-orders/${po.id}/pay/${pay.id}`); toast.success("Pembayaran dihapus & saldo dikembalikan"); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };

  const closePO = async (po) => { if (!window.confirm(`Tutup PO "${po.supplier}"?`)) return; try { await api.post(`/purchase-orders/${po.id}/close`); toast.success("PO ditutup"); load(); } catch (e) { toast.error(apiErr(e)); } };
  const deletePO = async (po) => { if (!window.confirm(`Hapus PO "${po.supplier}"? Stok yang sudah masuk akan dikembalikan.`)) return; try { await api.delete(`/purchase-orders/${po.id}`); toast.success("PO dihapus"); load(); } catch (e) { toast.error(apiErr(e)); } };

  const poProducts = products.filter((p) => p.name.toLowerCase().includes(poSearch.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const availableToAdd = products.filter((p) => !confirmRows[p.id]).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div>
      <PageHeader title="PO & Barang Masuk" subtitle={isOwner ? "Buat PO, terima barang, konfirmasi & bayar supplier. 1 slop = 10 bks." : "Input qty barang yang datang untuk setiap PO yang masih Open."}
        action={isOwner ? <button data-testid="create-po-btn" onClick={openCreate} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Buat PO</button> : null} />

      <div className="space-y-3">
        {list.map((po) => {
          const rc = RECEIPT[po.status] || RECEIPT.open;
          const locked = po.status === "received" || po.status === "closed";
          return (
            <div key={po.id} className="bg-white border border-border rounded-md p-5" data-testid={`po-${po.id}`}>
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div className="flex items-start gap-3">
                  <span className="h-10 w-10 rounded-md bg-blue-50 text-primary flex items-center justify-center shrink-0"><FileText size={20} weight="bold" /></span>
                  <div>
                    <div className="font-semibold flex items-center gap-2 flex-wrap">{po.supplier}
                      <span className={`text-[10px] uppercase tracking-wider rounded px-1.5 py-0.5 font-semibold ${rc.cls}`} data-testid={`po-status-${po.id}`}>{rc.label}</span>
                      {isOwner && po.payment_status && <span className={`text-[10px] uppercase tracking-wider rounded px-1.5 py-0.5 font-semibold ${PAYMENT[po.payment_status].cls}`}>{PAYMENT[po.payment_status].label}</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">{po.date} • {po.items.length} item{po.note ? ` • ${po.note}` : ""}</div>
                    {isOwner && <div className="text-xs text-muted-foreground mt-1">Nilai PO <b className="text-foreground tabular-nums">{rp(po.total_value)}</b> • Dibayar <b className="text-green-700 tabular-nums">{rp(po.paid_amount)}</b> • Sisa <b className="text-amber-600 tabular-nums">{rp(po.remaining)}</b></div>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 justify-end">
                  {!isOwner && (
                    <button data-testid={`receive-po-${po.id}`} onClick={() => openReceive(po)} className="h-9 px-3 rounded-md bg-primary text-white text-sm font-semibold flex items-center gap-1.5 hover:bg-[hsl(352,72%,38%)] transition-colors"><Truck size={16} weight="bold" /> Input Barang Datang</button>
                  )}
                  {isOwner && <>
                    {po.status === "awaiting_confirm" && <button data-testid={`confirm-po-${po.id}`} onClick={() => openConfirm(po, "confirm")} className="h-9 px-3 rounded-md bg-green-600 text-white text-sm font-semibold flex items-center gap-1.5 hover:bg-green-700 transition-colors"><CheckCircle size={16} weight="bold" /> Konfirmasi</button>}
                    {po.status === "open" && <button data-testid={`confirm-po-${po.id}`} onClick={() => openConfirm(po, "confirm")} className="h-9 px-3 rounded-md border border-green-600 text-green-700 text-sm font-semibold flex items-center gap-1.5 hover:bg-green-50 transition-colors"><CheckCircle size={16} weight="bold" /> Terima Barang</button>}
                    {po.status === "open" && <button data-testid={`edit-po-${po.id}`} onClick={() => openEdit(po)} className="h-9 px-3 rounded-md border border-border text-sm font-medium flex items-center gap-1.5 hover:bg-slate-50 transition-colors"><PencilSimple size={15} weight="bold" /> Edit</button>}
                    {locked && <button data-testid={`correct-po-${po.id}`} onClick={() => openConfirm(po, "correct")} className="h-9 px-3 rounded-md border border-border text-sm font-medium flex items-center gap-1.5 hover:bg-slate-50 transition-colors"><PencilSimple size={15} weight="bold" /> Koreksi</button>}
                    {po.payment_status !== "paid" && <button data-testid={`pay-po-${po.id}`} onClick={() => openPay(po)} className="h-9 px-3 rounded-md border border-border text-primary text-sm font-semibold flex items-center gap-1.5 hover:bg-blue-50 transition-colors"><HandCoins size={16} weight="bold" /> Bayar</button>}
                    <button data-testid={`export-po-${po.id}`} onClick={() => exportPOExcel(po)} className="h-9 px-3 rounded-md border border-border text-sm font-medium flex items-center gap-1.5 hover:bg-slate-50 transition-colors"><DownloadSimple size={15} weight="bold" /> Excel</button>
                    {po.status !== "closed" && <button data-testid={`close-po-${po.id}`} onClick={() => closePO(po)} className="h-9 px-3 rounded-md border border-border text-sm font-medium flex items-center gap-1.5 hover:bg-slate-50 transition-colors"><Lock size={15} weight="bold" /> Tutup</button>}
                    <button data-testid={`delete-po-${po.id}`} onClick={() => deletePO(po)} className="h-9 w-9 rounded-md border border-border text-red-600 flex items-center justify-center hover:bg-red-50 transition-colors"><Trash size={15} /></button>
                  </>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {po.items.map((it, i) => (
                  <span key={i} className="text-xs bg-slate-100 rounded px-2 py-1">
                    {it.name} <b className="tabular-nums">{it.ordered_qty} slop</b>
                    {(it.received_qty > 0) && <span className="text-green-700"> • diterima {it.received_qty}</span>}
                    {(po.status === "awaiting_confirm" && it.pending_qty > 0) && <span className="text-blue-700"> • datang {it.pending_qty}</span>}
                  </span>
                ))}
              </div>
              {isOwner && (po.payments || []).length > 0 && (
                <div className="mt-3 border-t border-border pt-3" data-testid={`po-payments-${po.id}`}>
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-bold mb-1.5">Riwayat Pembayaran</div>
                  <div className="space-y-1.5">
                    {po.payments.map((pay, i) => (
                      <div key={pay.id || i} className="flex items-center gap-2 text-sm flex-wrap" data-testid={`po-pay-row-${po.id}-${i}`}>
                        <span className="text-[10px] uppercase tracking-wider rounded px-1.5 py-0.5 font-semibold bg-amber-100 text-amber-800">{pay.kind || "Bayar"}</span>
                        <span className="text-xs text-muted-foreground">{pay.date}</span>
                        <span className="text-xs text-muted-foreground">• {pay.method === "transfer" ? "Rekening" : "Cash"}</span>
                        <span className="tabular-nums font-semibold text-red-600">−{rp(pay.amount)}</span>
                        {pay.id && <span className="flex gap-1 ml-auto">
                          <button data-testid={`edit-pay-${po.id}-${i}`} onClick={() => openEditPay(po, pay)} className="text-slate-500 hover:bg-slate-100 rounded p-1 inline-flex"><PencilSimple size={14} /></button>
                          <button data-testid={`del-pay-${po.id}-${i}`} onClick={() => delPay(po, pay)} className="text-red-600 hover:bg-red-50 rounded p-1 inline-flex"><Trash size={14} /></button>
                        </span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">{isOwner ? "Belum ada PO. Klik 'Buat PO' untuk memulai." : "Tidak ada PO yang perlu diterima saat ini."}</div>}
      </div>

      {isOwner && (
        <div className="mt-8">
          <button data-testid="toggle-history" onClick={() => setShowHistory(!showHistory)} className="flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors">
            <CaretDown size={16} className={`transition-transform ${showHistory ? "rotate-180" : ""}`} /> Riwayat (Arsip Barang Masuk & Pembelian lama)
          </button>
          {showHistory && (
            <div className="mt-3 grid md:grid-cols-2 gap-4">
              <div className="bg-white border border-border rounded-md p-4">
                <h3 className="font-semibold text-sm mb-2 flex items-center gap-2"><Truck size={16} /> Barang Masuk (lama)</h3>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {history.inbounds.map((r) => (
                    <div key={r.id} className="text-xs border border-border rounded p-2" data-testid={`hist-inbound-${r.id}`}>
                      <div className="font-medium">{r.supplier} <span className="text-muted-foreground font-normal">• {r.date}</span></div>
                      <div className="text-muted-foreground mt-1">{r.items.map((it) => `${it.name} (${it.qty} slop)`).join(", ")}</div>
                    </div>
                  ))}
                  {history.inbounds.length === 0 && <div className="text-xs text-muted-foreground py-4 text-center">Tidak ada arsip.</div>}
                </div>
              </div>
              <div className="bg-white border border-border rounded-md p-4">
                <h3 className="font-semibold text-sm mb-2 flex items-center gap-2"><Package size={16} /> Pembelian Supplier (lama)</h3>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {history.purchases.map((p) => (
                    <div key={p.id} className="text-xs border border-border rounded p-2 flex justify-between gap-2" data-testid={`hist-purchase-${p.id}`}>
                      <div><div className="font-medium">{p.supplier} <span className="text-muted-foreground font-normal">• {p.date}</span></div><div className="text-muted-foreground">{p.description || "-"}</div></div>
                      <div className="text-right shrink-0"><div className="tabular-nums">{rp(p.total_amount)}</div><div className={`text-[10px] ${p.status === "lunas" ? "text-green-700" : "text-amber-600"}`}>{p.status === "lunas" ? "Lunas" : "Belum Lunas"}</div></div>
                    </div>
                  ))}
                  {history.purchases.length === 0 && <div className="text-xs text-muted-foreground py-4 text-center">Tidak ada arsip.</div>}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit PO */}
      <Dialog open={!!poForm} onOpenChange={(o) => !o && setPoForm(null)}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{poForm?.id ? "Edit PO" : "Buat PO Baru"}</DialogTitle></DialogHeader>
          {poForm && <>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-sm font-medium">Supplier</label><input data-testid="po-supplier-input" value={poForm.supplier} onChange={(e) => setPoForm({ ...poForm, supplier: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
              <div><label className="text-sm font-medium">Tanggal PO</label><input data-testid="po-date-input" type="date" value={poForm.date} onChange={(e) => setPoForm({ ...poForm, date: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            </div>
            <div><label className="text-sm font-medium">Catatan</label><input value={poForm.note} onChange={(e) => setPoForm({ ...poForm, note: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <input value={poSearch} onChange={(e) => setPoSearch(e.target.value)} placeholder="Cari produk..." className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
            <div className="max-h-64 overflow-y-auto border border-border rounded-md">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2 w-24">Qty (slop)</th><th className="text-right px-3 py-2 w-28">Harga/bks</th><th className="text-right px-3 py-2 w-24">Subtotal</th></tr></thead>
                <tbody>
                  {poProducts.map((p) => {
                    const row = poForm.rows[p.id] || {};
                    const sub = (Number(row.ordered) || 0) * SLOP_PER * (row.cost === "" || row.cost == null ? (p.cost_price || 0) : Number(row.cost) || 0);
                    return (
                      <tr key={p.id} className={`border-t border-border ${Number(row.ordered) > 0 ? "bg-amber-50" : ""}`}>
                        <td className="px-3 py-1.5"><div className="font-medium leading-tight">{p.name}</div><div className="text-xs text-muted-foreground">Stok Gudang: {wh[p.id] ?? 0} bks</div></td>
                        <td className="px-3 py-1.5 text-right"><input data-testid={`po-ord-${p.id}`} type="number" min="0" step="0.5" value={row.ordered || ""} onChange={(e) => setPoForm({ ...poForm, rows: { ...poForm.rows, [p.id]: { ...row, ordered: e.target.value } } })} className="w-20 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                        <td className="px-3 py-1.5 text-right"><input data-testid={`po-cost-${p.id}`} type="number" min="0" value={row.cost ?? String(p.cost_price || 0)} onChange={(e) => setPoForm({ ...poForm, rows: { ...poForm.rows, [p.id]: { ...row, cost: e.target.value } } })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                        <td className="px-3 py-1.5 text-right tabular-nums font-semibold">{Number(row.ordered) > 0 ? rp(sub) : "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between bg-slate-50 rounded-md px-4 py-3">
              <span className="text-sm text-muted-foreground">Estimasi Total PO</span>
              <span className="font-head text-xl font-extrabold tabular-nums text-primary" data-testid="po-est-total">{rp(poEstTotal)}</span>
            </div>
          </>}
          <DialogFooter><button data-testid="save-po-btn" onClick={savePO} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan PO</button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Staff receive */}
      <Dialog open={!!receiveFor} onOpenChange={(o) => !o && setReceiveFor(null)}>
        <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Input Barang Datang{receiveFor ? ` — ${receiveFor.supplier}` : ""}</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground -mt-2">Isi jumlah aktual yang datang (dalam slop). Kosongkan bila belum datang.</p>
          <div className="max-h-80 overflow-y-auto border border-border rounded-md">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2 w-20">Dipesan</th><th className="text-right px-3 py-2 w-20">Diterima</th><th className="text-right px-3 py-2 w-24">Datang</th></tr></thead>
              <tbody>
                {receiveFor?.items.map((it) => (
                  <tr key={it.product_id} className="border-t border-border">
                    <td className="px-3 py-1.5">{it.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{it.ordered_qty}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-green-700">{it.received_qty || 0}</td>
                    <td className="px-3 py-1.5 text-right"><input data-testid={`recv-qty-${it.product_id}`} type="number" min="0" step="0.5" value={receiveQty[it.product_id] || ""} onChange={(e) => setReceiveQty({ ...receiveQty, [it.product_id]: e.target.value })} className="w-20 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter><button data-testid="submit-receive-btn" onClick={submitReceive} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Kirim ke Owner</button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Owner confirm / correct */}
      <Dialog open={!!confirmFor} onOpenChange={(o) => !o && setConfirmFor(null)}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{confirmMode === "correct" ? "Koreksi Penerimaan" : "Konfirmasi Penerimaan"}{confirmFor ? ` — ${confirmFor.supplier}` : ""}</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground -mt-2">{confirmMode === "correct" ? "Ubah qty diterima (absolut) & harga. Selisih otomatis disesuaikan ke stok gudang." : "Qty datang dari staff sudah terisi. Sesuaikan qty & harga beli bila perlu, lalu konfirmasi untuk menambah stok & update harga."}</p>
          <div className="max-h-72 overflow-y-auto border border-border rounded-md">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2 w-20">Pesan</th><th className="text-right px-3 py-2 w-24">{confirmMode === "correct" ? "Diterima" : "Datang"}</th><th className="text-right px-3 py-2 w-28">Harga/bks</th></tr></thead>
              <tbody>
                {Object.entries(confirmRows).map(([pid, v]) => (
                  <tr key={pid} className="border-t border-border">
                    <td className="px-3 py-1.5">{v.name}{v.isNew && <span className="ml-1 text-[10px] bg-blue-100 text-blue-700 rounded px-1 py-0.5">baru</span>}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{v.ordered}</td>
                    <td className="px-3 py-1.5 text-right"><input data-testid={`conf-qty-${pid}`} type="number" min="0" step="0.5" value={v.qty} onChange={(e) => setConfirmRows({ ...confirmRows, [pid]: { ...v, qty: e.target.value } })} className="w-20 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                    <td className="px-3 py-1.5 text-right"><input data-testid={`conf-cost-${pid}`} type="number" min="0" value={v.cost} onChange={(e) => setConfirmRows({ ...confirmRows, [pid]: { ...v, cost: e.target.value } })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2 items-end">
            <div className="flex-1"><label className="text-xs font-medium">Tambah item baru (titipan/tambahan)</label>
              <select data-testid="conf-add-select" value={addPid} onChange={(e) => setAddPid(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                <option value="">Pilih produk...</option>
                {availableToAdd.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <button data-testid="conf-add-btn" onClick={addConfirmItem} className="h-10 px-4 rounded-md border border-border font-semibold text-sm hover:bg-slate-50 transition-colors">Tambah</button>
          </div>
          <DialogFooter><button data-testid="submit-confirm-btn" onClick={submitConfirm} className="h-10 px-5 rounded-md bg-green-600 text-white font-semibold hover:bg-green-700 transition-colors">{confirmMode === "correct" ? "Simpan Koreksi" : "Konfirmasi & Tambah Stok"}</button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pay */}
      <Dialog open={!!payFor} onOpenChange={(o) => !o && setPayFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Pembayaran — {payFor?.supplier}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Nilai PO <b>{rp(payFor?.total_value || 0)}</b> • Sisa <b className="text-amber-600">{rp(payFor?.remaining || 0)}</b>. Nominal ini memotong saldo sesuai metode.</p>
          <div><label className="text-sm font-medium">Nominal Bayar (Rp)</label><MoneyInput data-testid="po-pay-amount" value={payAmt} onChange={(v) => setPayAmt(v)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          <div><label className="text-sm font-medium">Metode Pembayaran</label>
            <div className="mt-1 flex gap-2">
              <button type="button" data-testid="po-pay-cash" onClick={() => setPayMethod("cash")} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${payMethod === "cash" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Cash</button>
              <button type="button" data-testid="po-pay-transfer" onClick={() => setPayMethod("transfer")} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${payMethod === "transfer" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Transfer</button>
            </div>
          </div>
          <DialogFooter><button data-testid="po-confirm-pay-btn" onClick={doPay} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Bayar</button></DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Edit Payment */}
      <Dialog open={!!payEdit} onOpenChange={(o) => !o && setPayEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit Pembayaran — {payEdit?.po?.supplier}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{payEdit?.pay?.kind || "Pembayaran"} tanggal {payEdit?.pay?.date}. Perubahan otomatis menyesuaikan saldo.</p>
          <div><label className="text-sm font-medium">Nominal Bayar (Rp)</label><MoneyInput data-testid="po-pay-edit-amount" value={payEditAmt} onChange={(v) => setPayEditAmt(v)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          <div><label className="text-sm font-medium">Metode Pembayaran</label>
            <div className="mt-1 flex gap-2">
              <button type="button" data-testid="po-pay-edit-cash" onClick={() => setPayEditMethod("cash")} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${payEditMethod === "cash" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Cash</button>
              <button type="button" data-testid="po-pay-edit-transfer" onClick={() => setPayEditMethod("transfer")} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${payEditMethod === "transfer" ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>Transfer</button>
            </div>
          </div>
          <DialogFooter><button data-testid="po-save-edit-pay-btn" onClick={doEditPay} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
