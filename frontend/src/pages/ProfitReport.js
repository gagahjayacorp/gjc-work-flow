import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { ChartLineUp, TrendUp, Money, Scales, PencilSimple, WarningOctagon } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { OperationalRows } from "@/components/OperationalRows";

const todayStr = () => new Date().toISOString().slice(0, 10);
const parseD = (s) => new Date(s + "T00:00:00");
const DAY = 86400000;

export default function ProfitReport() {
  const [start, setStart] = useState(todayStr());
  const [end, setEnd] = useState(todayStr());
  const [branchFilter, setBranchFilter] = useState("");
  const [rows, setRows] = useState([]);
  const [branches, setBranches] = useState([]);
  const [directSales, setDirectSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [opex, setOpex] = useState([]);
  const [editDoc, setEditDoc] = useState(null);
  const [editVals, setEditVals] = useState({});
  const [money, setMoney] = useState({ cash: 0, qris: 0, discount: 0, operational: 0 });
  const [opItems, setOpItems] = useState([{ amount: "", note: "" }]);
  const [saving, setSaving] = useState(false);

  const range = { params: { start, end, ...(branchFilter ? { branch_id: branchFilter } : {}) } };
  const loadClosings = () => api.get("/closings", range).then((r) => setRows(r.data));
  useEffect(() => {
    api.get("/branches").then((r) => setBranches(r.data));
    api.get("/products").then((r) => setProducts(r.data));
  }, []);
  useEffect(() => {
    if (!start || !end || end < start) return;
    loadClosings();
    api.get("/direct-sales", { params: { start, end } }).then((r) => setDirectSales(r.data)).catch(() => setDirectSales([]));
    api.get("/opex", { params: { start, end } }).then((r) => setOpex(r.data)).catch(() => setOpex([]));
  }, [start, end, branchFilter]);

  const openEdit = (c) => {
    setEditDoc(c);
    const v = {}; c.items.forEach((it) => (v[it.product_id] = it.closing));
    setEditVals(v);
    setMoney({ cash: c.total_cash || 0, qris: c.total_qris || 0, bundling_25: c.bundling_25 || 0, bundling_29: c.bundling_29 || 0, diskon_partai: c.diskon_partai || 0 });
    setOpItems(c.operational_items && c.operational_items.length ? c.operational_items.map((o) => ({ amount: String(o.amount), note: o.note || "" })) : [{ amount: String(c.operational_cost || 0), note: "" }]);
  };
  const saveEdit = async () => {
    setSaving(true);
    try {
      const items = editDoc.items.map((it) => ({ product_id: it.product_id, closing_qty: Number(editVals[it.product_id] || 0) }));
      const operational_items = opItems.map((r) => ({ amount: Number(r.amount) || 0, note: (r.note || "").trim() }));
      await api.put(`/closings/${editDoc.id}`, { items, total_cash: Number(money.cash) || 0, total_qris: Number(money.qris) || 0, bundling_25: Number(money.bundling_25) || 0, bundling_29: Number(money.bundling_29) || 0, diskon_partai: Number(money.diskon_partai) || 0, operational_items });
      toast.success("Closing dikoreksi & dihitung ulang");
      setEditDoc(null); loadClosings();
    } catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  const byBranch = {};
  rows.forEach((c) => {
    const b = byBranch[c.branch_id] || { name: c.branch_name, omzet: 0, cash: 0, qris: 0, discount: 0, operational: 0, profit: 0, sold: 0, selisih: 0, closed: false };
    b.omzet += c.total_omzet; b.cash += (c.total_cash || 0); b.qris += (c.total_qris || 0); b.discount += c.discount; b.operational += c.operational_cost; b.profit += c.profit; b.sold += c.total_sold; b.selisih += (c.selisih || 0); b.closed = true;
    byBranch[c.branch_id] = b;
  });
  const list = branches.map((br) => ({ id: br.id, ...(byBranch[br.id] || { name: br.name, omzet: 0, cash: 0, qris: 0, discount: 0, operational: 0, profit: 0, sold: 0, selisih: 0, closed: false }) }));

  // Penjualan Langsung Gudang — baris sejajar cabang
  const costMap = {}; products.forEach((p) => (costMap[p.id] = p.cost_price || 0));
  const dsAgg = directSales.reduce((a, s) => {
    let sold = 0, hpp = 0;
    (s.items || []).forEach((it) => { sold += (it.qty || 0); hpp += (it.qty || 0) * (costMap[it.product_id] || 0); });
    a.sold += sold; a.hpp += hpp;
    a.omzet += (s.subtotal || 0);
    a.discount += (s.discount || 0);
    a.cash += (s.total || 0);
    return a;
  }, { sold: 0, hpp: 0, omzet: 0, discount: 0, cash: 0 });
  const dsRow = { name: "Penjualan Langsung Gudang", sold: dsAgg.sold, omzet: dsAgg.omzet, cash: dsAgg.cash, qris: 0, discount: dsAgg.discount, operational: 0, profit: dsAgg.omzet - dsAgg.hpp - dsAgg.discount, selisih: 0, closed: directSales.length > 0, isDirect: true };

  // Filter cabang: saat cabang dipilih → hanya baris cabang itu (tanpa Penjualan Langsung Gudang)
  const allRows = branchFilter ? list.filter((b) => b.id === branchFilter) : [...list, dsRow];
  const tot = allRows.reduce((a, b) => ({ omzet: a.omzet + b.omzet, cash: a.cash + b.cash, qris: a.qris + b.qris, discount: a.discount + b.discount, operational: a.operational + b.operational, profit: a.profit + b.profit, sold: a.sold + b.sold, selisih: a.selisih + b.selisih }), { omzet: 0, cash: 0, qris: 0, discount: 0, operational: 0, profit: 0, sold: 0, selisih: 0 });

  // OPEX proporsional: overlap hari antara periode item & range filter.
  // Saat cabang dipilih → hanya OPEX ter-tag cabang itu (Head Office tidak dipotong).
  const opexRelevant = branchFilter ? opex.filter((o) => o.target === branchFilter) : opex;
  const opexTotal = Math.round(opexRelevant.reduce((sum, o) => {
    if (!o.start_date || !o.end_date) return sum;
    const os = parseD(o.start_date), oe = parseD(o.end_date), rs = parseD(start), re = parseD(end);
    const ovStart = os > rs ? os : rs;
    const ovEnd = oe < re ? oe : re;
    const overlapDays = Math.floor((ovEnd - ovStart) / DAY) + 1;
    if (overlapDays <= 0) return sum;
    const totalDays = Math.floor((oe - os) / DAY) + 1;
    return sum + (o.amount || 0) * overlapDays / totalDays;
  }, 0));

  const editPreview = editDoc ? (() => {
    let sold = 0, omzet = 0;
    editDoc.items.forEach((it) => { const s = it.opening + it.refilled + (it.restocked || 0) - Number(editVals[it.product_id] || 0); sold += s; omzet += s * (it.price || 0); });
    const totalOp = opItems.reduce((a, r) => a + (Number(r.amount) || 0), 0);
    const disc = (Number(money.bundling_25) || 0) * 1000 + (Number(money.bundling_29) || 0) * 2000 + (Number(money.diskon_partai) || 0);
    const moneyIn = (Number(money.cash) || 0) + (Number(money.qris) || 0) + disc + totalOp;
    return { sold, omzet, profit: omzet - disc - totalOp, selisih: moneyIn - omzet };
  })() : null;

  return (
    <div>
      <PageHeader title="Laporan Profit" subtitle="Rekap omzet & profit per cabang + penjualan langsung gudang." action={
        <div className="flex items-center gap-2 flex-wrap">
          <select data-testid="profit-branch-filter" value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
            <option value="">Semua Cabang</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <input data-testid="profit-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <span className="text-muted-foreground text-sm">s/d</span>
          <input data-testid="profit-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        </div>
      } />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Total Terjual</span><span className="h-9 w-9 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center"><TrendUp size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3">{tot.sold}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Total Omzet</span><span className="h-9 w-9 rounded-md bg-blue-50 text-primary flex items-center justify-center"><Money size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3">{rp(tot.omzet)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Total Selisih</span><span className="h-9 w-9 rounded-md bg-amber-50 text-[hsl(38,92%,40%)] flex items-center justify-center"><Scales size={18} weight="bold" /></span></div><div className={`font-head text-2xl font-extrabold mt-3 ${tot.selisih === 0 ? "" : "text-amber-600"}`}>{rp(tot.selisih)}</div></div>
        <div className="bg-primary text-white rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-white/70 font-semibold">Total Gross Profit</span><span className="h-9 w-9 rounded-md bg-white/20 flex items-center justify-center"><ChartLineUp size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3">{rp(tot.profit)}</div></div>
      </div>

      <div className="bg-white border border-border rounded-md overflow-x-auto hidden sm:block">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr><th className="text-left px-4 py-3">Cabang</th><th className="text-right px-4 py-3">Terjual</th><th className="text-right px-4 py-3">Omzet</th><th className="text-right px-4 py-3">Cash</th><th className="text-right px-4 py-3">QRIS</th><th className="text-right px-4 py-3">Diskon</th><th className="text-right px-4 py-3">Operasional</th><th className="text-right px-4 py-3">Gross Profit</th><th className="text-right px-4 py-3">Selisih</th><th className="text-center px-4 py-3">Status</th></tr>
          </thead>
          <tbody>
            {allRows.map((b, i) => (
              <tr key={i} className={`border-t border-border hover:bg-slate-50 transition-colors ${b.isDirect ? "bg-green-50/40" : ""}`} data-testid={b.isDirect ? "profit-row-direct" : `profit-row-${i}`}>
                <td className="px-4 py-3 font-medium">{b.name}{b.isDirect && <span className="ml-2 text-[10px] uppercase tracking-wider bg-green-100 text-green-700 rounded px-1.5 py-0.5 font-semibold">Gudang</span>}</td>
                <td className="px-4 py-3 text-right tabular-nums">{b.sold}</td>
                <td className="px-4 py-3 text-right tabular-nums">{rp(b.omzet)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{rp(b.cash)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{rp(b.qris)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{rp(b.discount)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{rp(b.operational)}</td>
                <td className="px-4 py-3 text-right tabular-nums font-bold text-green-700">{rp(b.profit)}</td>
                <td className={`px-4 py-3 text-right tabular-nums font-semibold ${b.selisih === 0 ? "text-muted-foreground" : "text-amber-600"}`}>{rp(b.selisih)}</td>
                <td className="px-4 py-3 text-center">{b.closed ? <span className="text-green-700 text-xs font-semibold">{b.isDirect ? "Ada transaksi ✓" : "Closing ✓"}</span> : <span className="text-muted-foreground text-xs">{b.isDirect ? "Belum ada" : "Belum closing"}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="sm:hidden space-y-3" data-testid="profit-cards-mobile">
        {allRows.map((b, i) => (
          <div key={i} className={`bg-white border border-border rounded-md p-4 ${b.isDirect ? "bg-green-50/40" : ""}`} data-testid={b.isDirect ? "profit-card-direct" : `profit-card-${i}`}>
            <div className="font-semibold mb-3 flex items-center gap-2">{b.name}{b.isDirect && <span className="text-[10px] uppercase tracking-wider bg-green-100 text-green-700 rounded px-1.5 py-0.5 font-semibold">Gudang</span>}</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Terjual</span><span className="tabular-nums font-medium">{b.sold}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Omzet</span><span className="tabular-nums font-medium">{rp(b.omzet)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Cash</span><span className="tabular-nums">{rp(b.cash)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">QRIS</span><span className="tabular-nums">{rp(b.qris)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Diskon</span><span className="tabular-nums">{rp(b.discount)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Operasional</span><span className="tabular-nums">{rp(b.operational)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Gross Profit</span><span className="tabular-nums font-bold text-green-700">{rp(b.profit)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Selisih</span><span className={`tabular-nums font-semibold ${b.selisih === 0 ? "" : "text-amber-600"}`}>{rp(b.selisih)}</span></div>
              <div className="flex justify-between col-span-2 pt-2 border-t border-border"><span className="text-muted-foreground">Status</span><span className="text-xs font-semibold">{b.closed ? <span className="text-green-700">{b.isDirect ? "Ada transaksi ✓" : "Closing ✓"}</span> : <span className="text-muted-foreground">{b.isDirect ? "Belum ada" : "Belum closing"}</span>}</span></div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 bg-white border border-border rounded-md overflow-hidden w-full max-w-md" data-testid="profit-net-summary">
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-border">
          <span className="text-sm text-muted-foreground">Total Gross Profit {branchFilter ? `(${allRows[0]?.name || "cabang"})` : "(semua cabang + gudang)"}</span>
          <span className="tabular-nums font-bold text-green-700 shrink-0" data-testid="summary-gross-profit">{rp(tot.profit)}</span>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-border">
          <span className="text-sm text-muted-foreground">Total OPEX Eksternal <span className="text-xs">(proporsional periode)</span></span>
          <span className="tabular-nums font-semibold text-red-600 shrink-0" data-testid="summary-opex">− {rp(opexTotal)}</span>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 bg-primary text-white">
          <span className="text-sm font-semibold">Net Profit Bisnis</span>
          <span className="font-head text-xl font-extrabold tabular-nums shrink-0" data-testid="summary-net-profit">{rp(tot.profit - opexTotal)}</span>
        </div>
      </div>

      {(() => {
        const minus = [];
        rows.forEach((c) => c.items.forEach((it) => { if ((it.sold ?? 0) < 0) minus.push({ ...it, branch_name: c.branch_name, date: c.date }); }));
        if (minus.length === 0) return null;
        return (
          <div className="mt-8" data-testid="minus-section">
            <div className="flex items-center gap-2 mb-3">
              <WarningOctagon size={22} weight="fill" className="text-red-600" />
              <h2 className="font-head text-lg font-bold">Barang Minus (Stok Fisik Melebihi Ketersediaan)</h2>
              <span className="ml-1 inline-flex px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-bold" data-testid="minus-count">{minus.length}</span>
            </div>
            <p className="text-sm text-muted-foreground mb-3">Sisa fisik yang dilaporkan lebih besar dari stok yang tersedia (Stok Awal + Restok + Total Refill). Perlu dicek — kemungkinan salah input atau ada barang masuk yang belum tercatat.</p>
            <div className="bg-white border border-red-200 rounded-md overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <thead className="bg-red-50 text-red-700 text-xs uppercase tracking-wider">
                  <tr><th className="text-left px-4 py-3">Cabang</th><th className="text-left px-4 py-3">Tanggal</th><th className="text-left px-4 py-3">Barang</th><th className="text-right px-4 py-3">Stok Awal</th><th className="text-right px-4 py-3">Restok</th><th className="text-right px-4 py-3">Total Refill</th><th className="text-right px-4 py-3">Sisa Fisik</th><th className="text-right px-4 py-3">Minus</th></tr>
                </thead>
                <tbody>
                  {minus.map((m, i) => (
                    <tr key={i} className="border-t border-red-100 hover:bg-red-50/50 transition-colors" data-testid={`minus-row-${i}`}>
                      <td className="px-4 py-3 font-medium">{m.branch_name}</td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">{m.date}</td>
                      <td className="px-4 py-3">{m.name}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{m.opening}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{m.restocked || 0}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{m.refilled}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{m.closing}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-bold text-red-600">{m.sold}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      <h2 className="font-head text-lg font-bold mt-8 mb-3">Detail &amp; Koreksi Closing</h2>
      <div className="space-y-3">
        {rows.length === 0 && <div className="text-center text-muted-foreground py-10 bg-white border border-border rounded-md">Belum ada closing pada rentang tanggal ini.</div>}
        {rows.map((c) => (
          <div key={c.id} className="bg-white border border-border rounded-md p-4 flex items-center justify-between flex-wrap gap-3" data-testid={`closing-detail-${c.id}`}>
            <div>
              <div className="font-semibold">{c.branch_name} <span className="text-xs text-muted-foreground font-normal">• {c.date} • {c.items.length} SKU • oleh {c.created_by}{c.edited_by ? ` • dikoreksi ${c.edited_by}` : ""}</span></div>
              <div className="text-xs text-muted-foreground mt-1">Terjual {c.total_sold} • Omzet {rp(c.total_omzet)} • Gross Profit {rp(c.profit)} • Selisih <b className={(c.selisih || 0) === 0 ? "" : "text-amber-600"}>{rp(c.selisih)}</b></div>
            </div>
            <button data-testid={`edit-closing-${c.id}`} onClick={() => openEdit(c)} className="h-9 px-4 rounded-md border border-border text-primary font-semibold flex items-center gap-2 hover:bg-blue-50 transition-colors"><PencilSimple size={16} weight="bold" /> Koreksi Sisa Stok</button>
          </div>
        ))}
      </div>

      <Dialog open={!!editDoc} onOpenChange={(o) => !o && setEditDoc(null)}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Koreksi Closing — {editDoc?.branch_name} ({editDoc?.date})</DialogTitle></DialogHeader>
          {editDoc && (
            <>
              <div className="max-h-72 overflow-y-auto border border-border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2">Awal</th><th className="text-right px-3 py-2">Restok</th><th className="text-right px-3 py-2">Total Refill</th><th className="text-right px-3 py-2 w-24">Sisa Fisik</th><th className="text-right px-3 py-2">Terjual</th></tr></thead>
                  <tbody>
                    {editDoc.items.map((it) => {
                      const s = it.opening + it.refilled + (it.restocked || 0) - Number(editVals[it.product_id] || 0);
                      return (
                        <tr key={it.product_id} className="border-t border-border">
                          <td className="px-3 py-1.5">{it.name}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{it.opening}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{it.restocked || 0}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{it.refilled}</td>
                          <td className="px-3 py-1.5 text-right"><input data-testid={`edit-qty-${it.product_id}`} type="number" min="0" value={editVals[it.product_id] ?? ""} onChange={(e) => setEditVals({ ...editVals, [it.product_id]: e.target.value })} className="w-20 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                          <td className={`px-3 py-1.5 text-right tabular-nums font-semibold ${s > 0 ? "text-green-700" : s < 0 ? "text-red-600" : ""}`}>{s}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div><label className="text-xs font-medium">Total Cash</label><MoneyInput data-testid="edit-cash" value={money.cash} onChange={(v) => setMoney({ ...money, cash: v })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Total QRIS</label><MoneyInput data-testid="edit-qris" value={money.qris} onChange={(v) => setMoney({ ...money, qris: v })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Bundling 25k (paket)</label><input data-testid="edit-b25" type="number" min="0" value={money.bundling_25} onChange={(e) => setMoney({ ...money, bundling_25: e.target.value })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Bundling 28k (paket)</label><input data-testid="edit-b29" type="number" min="0" value={money.bundling_29} onChange={(e) => setMoney({ ...money, bundling_29: e.target.value })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Diskon Partai (Rp)</label><MoneyInput data-testid="edit-partai" value={money.diskon_partai} onChange={(v) => setMoney({ ...money, diskon_partai: v })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
              </div>
              <div>
                <label className="text-xs font-medium">Biaya Operasional (rincian)</label>
                <div className="mt-1"><OperationalRows items={opItems} onChange={setOpItems} /></div>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center bg-slate-50 rounded-md p-3 text-sm">
                <div><div className="text-xs text-muted-foreground">Terjual</div><b>{editPreview.sold}</b></div>
                <div><div className="text-xs text-muted-foreground">Omzet</div><b>{rp(editPreview.omzet)}</b></div>
                <div><div className="text-xs text-muted-foreground">Gross Profit</div><b className="text-green-700">{rp(editPreview.profit)}</b></div>
                <div><div className="text-xs text-muted-foreground">Selisih</div><b className={editPreview.selisih === 0 ? "" : "text-amber-600"}>{rp(editPreview.selisih)}</b></div>
              </div>
            </>
          )}
          <DialogFooter><button data-testid="save-edit-closing-btn" onClick={saveEdit} disabled={saving} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Menyimpan..." : "Simpan & Hitung Ulang"}</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
