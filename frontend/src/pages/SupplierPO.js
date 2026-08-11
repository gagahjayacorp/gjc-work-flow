import { useEffect, useState } from "react";
import api from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { MagnifyingGlass, Printer, DownloadSimple, ClipboardText } from "@phosphor-icons/react";
import { toast } from "sonner";

const SLOP_PER = 10;

export default function SupplierPO() {
  const [products, setProducts] = useState([]);
  const [wh, setWh] = useState({});
  const [poDate, setPoDate] = useState(new Date().toISOString().slice(0, 10));
  const [supplier, setSupplier] = useState("");
  const [qty, setQty] = useState({});
  const [q, setQ] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [onlyFilled, setOnlyFilled] = useState(false);

  useEffect(() => {
    api.get("/products").then((r) => setProducts(r.data));
    api.get("/warehouse/availability").then((r) => setWh(r.data));
  }, []);

  const rows = products
    .filter((p) => p.name.toLowerCase().includes(q.toLowerCase())
      && (priceFilter === "" || (p.price || 0) === Number(priceFilter))
      && (!onlyFilled || Number(qty[p.id] || 0) > 0))
    .sort((a, b) => a.name.localeCompare(b.name));

  const subtotalOf = (p) => (Number(qty[p.id]) || 0) * (p.cost_price || 0) * SLOP_PER;
  const grandTotal = products.reduce((s, p) => s + subtotalOf(p), 0);
  const totalSlop = products.reduce((s, p) => s + (Number(qty[p.id]) || 0), 0);

  const poItems = () => products
    .filter((p) => Number(qty[p.id] || 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ name: p.name, slop: Number(qty[p.id]) }));

  const exportExcel = () => {
    const items = poItems();
    if (items.length === 0) return toast.error("Isi minimal 1 QTY PO dulu");
    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [
      [esc("PURCHASE ORDER SUPPLIER")],
      [esc("Tanggal PO"), esc(poDate)],
      [esc("Supplier"), esc(supplier || "-")],
      [],
      [esc("No"), esc("Nama Produk"), esc("QTY PO (slop)")],
      ...items.map((it, i) => [esc(i + 1), esc(it.name), esc(it.slop)]),
    ];
    const csv = "\uFEFF" + lines.map((r) => r.join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `PO_${supplier || "Supplier"}_${poDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("File Excel (CSV) diunduh");
  };

  const printPDF = () => {
    if (poItems().length === 0) return toast.error("Isi minimal 1 QTY PO dulu");
    window.print();
  };

  return (
    <div>
      <style>{`@media print { body * { visibility: hidden !important; } .po-print, .po-print * { visibility: visible !important; } .po-print { position: absolute; left: 0; top: 0; width: 100%; padding: 24px; } }`}</style>

      <PageHeader title="PO ke Supplier" subtitle="Buat Purchase Order dalam satuan slop (1 slop = 10 bks). Tidak disimpan ke sistem — langsung cetak PDF atau unduh Excel."
        action={
          <div className="flex gap-2">
            <button data-testid="po-export-excel" onClick={exportExcel} className="h-10 px-4 rounded-md border border-border font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors"><DownloadSimple size={18} weight="bold" /> Excel</button>
            <button data-testid="po-print-pdf" onClick={printPDF} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Printer size={18} weight="bold" /> Cetak PDF</button>
          </div>
        } />

      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <div><label className="text-sm font-medium">Tanggal PO</label><input type="date" data-testid="po-date" value={poDate} onChange={(e) => setPoDate(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none" /></div>
        <div><label className="text-sm font-medium">Supplier</label><input data-testid="po-supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Nama supplier" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <div className="relative flex-1 min-w-[160px]">
          <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input data-testid="po-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-9 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        </div>
        <select data-testid="po-price-filter" value={priceFilter} onChange={(e) => setPriceFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
          <option value="">Semua Harga</option>
          {[...new Set(products.map((p) => p.price || 0))].sort((a, b) => a - b).map((pr) => <option key={pr} value={pr}>{rp(pr)}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm cursor-pointer whitespace-nowrap"><input data-testid="po-only-filled" type="checkbox" checked={onlyFilled} onChange={(e) => setOnlyFilled(e.target.checked)} /> Hanya yang diisi</label>
      </div>

      <div className="bg-white border border-border rounded-md max-h-[58vh] overflow-y-auto">
        <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10">
          <span className="flex-1">Produk</span>
          <span className="w-16 text-right">Sisa Gdg</span>
          <span className="w-24 text-right hidden sm:block">Beli/bks</span>
          <span className="w-20 text-right">QTY PO</span>
          <span className="w-24 text-right">Subtotal</span>
        </div>
        {rows.map((p) => {
          const has = Number(qty[p.id] || 0) > 0;
          const avail = wh[p.id] ?? 0;
          return (
            <div key={p.id} className={`flex items-center gap-2 px-3 py-2 border-t border-border ${has ? "bg-amber-50" : ""}`}>
              <div className="flex-1 min-w-0"><div className="font-medium leading-tight break-words">{p.name}</div><div className="text-xs text-muted-foreground sm:hidden">{rp(p.cost_price)}/bks</div></div>
              <span className={`w-16 text-right tabular-nums ${avail <= 0 ? "text-red-600 font-bold" : "text-muted-foreground"}`}>{avail}</span>
              <span className="w-24 text-right tabular-nums text-muted-foreground hidden sm:block">{rp(p.cost_price)}</span>
              <input data-testid={`po-qty-${p.id}`} type="number" min="0" step="0.5" value={qty[p.id] || ""} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} className="w-20 shrink-0 h-9 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
              <span className="w-24 text-right tabular-nums font-semibold">{has ? rp(subtotalOf(p)) : "-"}</span>
            </div>
          );
        })}
        {rows.length === 0 && <div className="px-3 py-10 text-center text-muted-foreground">Tidak ada produk sesuai filter.</div>}
      </div>

      <div className="mt-4 bg-white border border-border rounded-md p-5 flex items-center justify-between flex-wrap gap-3">
        <div className="text-sm text-muted-foreground">Total QTY PO: <b className="text-foreground tabular-nums">{totalSlop} slop</b> ({Math.round(totalSlop * SLOP_PER)} bks)</div>
        <div className="text-right"><div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Estimasi Total PO</div><div className="font-head text-2xl font-extrabold tabular-nums text-primary" data-testid="po-grand-total">{rp(grandTotal)}</div></div>
      </div>

      {/* Printable area — only Nama Produk & QTY PO */}
      <div className="po-print hidden">
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <ClipboardText size={28} weight="bold" />
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Purchase Order Supplier</h1>
        </div>
        <table style={{ width: "100%", marginBottom: 20, fontSize: 14 }}>
          <tbody>
            <tr><td style={{ padding: "2px 0", width: 140, color: "#555" }}>Tanggal PO</td><td style={{ fontWeight: 600 }}>: {poDate}</td></tr>
            <tr><td style={{ padding: "2px 0", color: "#555" }}>Supplier</td><td style={{ fontWeight: 600 }}>: {supplier || "-"}</td></tr>
          </tbody>
        </table>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left", borderBottom: "2px solid #000", padding: "8px 6px", width: 50 }}>No</th>
              <th style={{ textAlign: "left", borderBottom: "2px solid #000", padding: "8px 6px" }}>Nama Produk</th>
              <th style={{ textAlign: "right", borderBottom: "2px solid #000", padding: "8px 6px", width: 140 }}>QTY PO (slop)</th>
            </tr>
          </thead>
          <tbody>
            {poItems().map((it, i) => (
              <tr key={i}>
                <td style={{ borderBottom: "1px solid #ccc", padding: "6px" }}>{i + 1}</td>
                <td style={{ borderBottom: "1px solid #ccc", padding: "6px" }}>{it.name}</td>
                <td style={{ borderBottom: "1px solid #ccc", padding: "6px", textAlign: "right" }}>{it.slop}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
