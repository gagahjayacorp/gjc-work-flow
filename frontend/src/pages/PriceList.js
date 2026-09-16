import { useEffect, useState } from "react";
import api from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, rp } from "@/components/ui-kit";
import { exportPriceListXlsx } from "@/lib/excel";
import { Tag, MagnifyingGlass, DownloadSimple } from "@phosphor-icons/react";

export default function PriceList() {
  const { isOwner } = useAuth();
  const [products, setProducts] = useState([]);
  const [q, setQ] = useState("");
  const [priceFilter, setPriceFilter] = useState("");

  useEffect(() => { api.get("/products").then((r) => setProducts(r.data)); }, []);

  const rows = products
    .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) && (priceFilter === "" || (p.price || 0) === Number(priceFilter)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const prices = [...new Set(products.map((p) => p.price || 0))].sort((a, b) => a - b);

  return (
    <div>
      <PageHeader title="Daftar Harga (Price List)" subtitle="Semua SKU dan harga jual. Cari cepat atau saring berdasarkan harga."
        action={<button data-testid="pricelist-export-btn" onClick={() => exportPriceListXlsx(rows)} className="h-10 px-4 rounded-md border border-border font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors"><DownloadSimple size={18} weight="bold" /> Export Excel</button>} />
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative flex-1 min-w-[160px]">
          <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input data-testid="pricelist-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-9 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        </div>
        <select data-testid="pricelist-price-filter" value={priceFilter} onChange={(e) => setPriceFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
          <option value="">Semua Harga</option>
          {prices.map((pr) => <option key={pr} value={pr}>{rp(pr)}</option>)}
        </select>
      </div>

      <div className="bg-white border border-border rounded-md max-h-[72vh] overflow-y-auto">
        <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10">
          <span className="flex-1">Produk</span>
          {isOwner && <span className="w-28 text-right">Harga Beli</span>}
          <span className="w-28 text-right">Harga Jual</span>
        </div>
        {rows.map((p) => (
          <div key={p.id} className="flex items-center gap-2 px-4 py-3 border-t border-border" data-testid={`pricelist-row-${p.id}`}>
            <div className="flex-1 min-w-0 flex items-center gap-2">
              <span className="h-8 w-8 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0"><Tag size={16} weight="bold" /></span>
              <span className="font-medium break-words">{p.name}</span>
            </div>
            {isOwner && <span className="w-28 text-right font-head font-bold tabular-nums text-slate-600" data-testid={`pricelist-cost-${p.id}`}>{rp(p.cost_price)}</span>}
            <span className="w-28 text-right font-head font-bold tabular-nums text-primary">{rp(p.price)}</span>
          </div>
        ))}
        {rows.length === 0 && <div className="text-center text-muted-foreground py-16">Tidak ada produk yang cocok.</div>}
      </div>
    </div>
  );
}
