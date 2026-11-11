import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { exportClosingDetailXlsx } from "@/lib/excel";
import { MagnifyingGlass, PencilSimple, CaretDown, Scales, DownloadSimple } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { OperationalRows } from "@/components/OperationalRows";
import { DataRepairPanel } from "@/components/DataRepairPanel";

export default function AuditReport() {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState([]);
  const [expanded, setExpanded] = useState({});
  const [editDoc, setEditDoc] = useState(null);
  const [editVals, setEditVals] = useState({});
  const [money, setMoney] = useState({ cash: 0, qris: 0, discount: 0, operational: 0 });
  const [opItems, setOpItems] = useState([{ amount: "", note: "" }]);
  const [saving, setSaving] = useState(false);

  const load = () => api.get("/closings", { params: { date } }).then((r) => setRows(r.data));
  useEffect(() => { load(); }, [date]);

  const sortedItems = (its) => [...its].sort((a, b) => (a.name || "").localeCompare(b.name || ""));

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
      setEditDoc(null); load();
    } catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  const editPreview = editDoc ? (() => {
    let sold = 0, omzetSystem = 0, hpp = 0;
    editDoc.items.forEach((it) => { const s = it.opening + (it.restocked || 0) + it.refilled - (it.transferred_out || 0) - Number(editVals[it.product_id] || 0); sold += s; omzetSystem += s * (it.price || 0); hpp += s * (it.cost || 0); });
    const totalOp = opItems.reduce((a, r) => a + (Number(r.amount) || 0), 0);
    const disc = (Number(money.bundling_25) || 0) * 1000 + (Number(money.bundling_29) || 0) * 2000 + (Number(money.diskon_partai) || 0);
    const cash = Number(money.cash) || 0, qris = Number(money.qris) || 0;
    const omzetReal = cash + qris + disc + totalOp;
    const gross = cash + qris - hpp;
    return { sold, omzet: omzetReal, profit: gross, selisih: omzetReal - omzetSystem };
  })() : null;

  return (
    <div>
      <PageHeader title="Laporan Audit Closing" subtitle="Cek detail qty, selisih uang harian per cabang & daftar barang terjual. Koreksi stok/omzet bila ada salah input." action={
        <input data-testid="audit-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
      } />

      <DataRepairPanel closings={rows} onDone={load} />

      {rows.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada closing pada tanggal ini.</div>}

      <div className="space-y-4">
        {rows.map((c) => {
          const soldItems = sortedItems(c.items).filter((it) => (it.sold || 0) !== 0);
          return (
            <div key={c.id} className="bg-white border border-border rounded-md" data-testid={`audit-closing-${c.id}`}>
              <div className="p-4 flex items-start gap-3 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-lg">{c.branch_name}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{c.items.length} SKU • oleh {c.created_by}{c.edited_by ? ` • dikoreksi ${c.edited_by}` : ""}</div>
                  {(c.discrepancy_items || c.items.filter((it) => (it.sold || 0) < 0).length) > 0 && (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-red-50 border border-red-200 text-red-700 px-2.5 py-1 text-xs font-semibold" data-testid={`audit-discrepancy-${c.id}`}>
                      <Scales size={13} weight="bold" /> {c.discrepancy_items || c.items.filter((it) => (it.sold || 0) < 0).length} item selisih (terjual negatif) — perlu ditinjau
                    </div>
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm">
                    <span>Terjual <b>{c.total_sold}</b></span>
                    <span>Omzet <b>{rp(c.total_omzet)}</b></span>
                    <span>Cash <b>{rp(c.total_cash || 0)}</b></span>
                    <span>QRIS <b>{rp(c.total_qris || 0)}</b></span>
                    <span>Gross Profit <b className="text-green-700">{rp(c.profit)}</b></span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-xs text-muted-foreground" data-testid={`audit-breakdown-${c.id}`}>
                    <span>Bundling 25k: <b className="text-slate-700">{c.bundling_25 || 0} paket</b> = {rp((c.bundling_25 || 0) * 1000)}</span>
                    <span>Bundling 28k: <b className="text-slate-700">{c.bundling_29 || 0} paket</b> = {rp((c.bundling_29 || 0) * 2000)}</span>
                    <span>Diskon Partai: <b className="text-slate-700">{rp(c.diskon_partai || 0)}</b></span>
                    <span>Operasional: <b className="text-slate-700">{rp(c.operational_cost || 0)}</b></span>
                  </div>
                  {c.operational_items && c.operational_items.length > 1 && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-muted-foreground pl-1" data-testid={`audit-op-breakdown-${c.id}`}>
                      {c.operational_items.map((o, i) => <span key={i}>• {o.note || "Operasional"}: {rp(o.amount)}</span>)}
                    </div>
                  )}
                  <div className="mt-1.5 text-sm">
                    <span className="flex items-center gap-1"><Scales size={14} /> Selisih <b className={(c.selisih || 0) === 0 ? "" : "text-amber-600"}>{rp(c.selisih)}</b></span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button data-testid={`toggle-audit-${c.id}`} onClick={() => setExpanded({ ...expanded, [c.id]: !expanded[c.id] })} className="h-9 px-3 rounded-md border border-border text-sm font-semibold flex items-center gap-1 hover:bg-slate-50 transition-colors">Barang Terjual <CaretDown size={14} className={expanded[c.id] ? "rotate-180 transition-transform" : "transition-transform"} /></button>
                  <button data-testid={`audit-edit-${c.id}`} onClick={() => openEdit(c)} className="h-9 px-3 rounded-md border border-border text-primary font-semibold flex items-center gap-2 hover:bg-red-50 transition-colors"><PencilSimple size={16} weight="bold" /> Koreksi</button>
                  <button data-testid={`audit-export-${c.id}`} onClick={() => exportClosingDetailXlsx(c)} className="h-9 px-3 rounded-md border border-border font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors"><DownloadSimple size={16} weight="bold" /> Export</button>
                </div>
              </div>
              {expanded[c.id] && (
                <div className="border-t border-border">
                  <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider font-semibold"><span className="flex-1">Barang (Awal · Restok · Refill · Transfer · Sisa)</span><span className="w-16 text-right">Terjual</span><span className="w-24 text-right">Omzet</span></div>
                  {soldItems.length === 0 && <div className="px-4 py-4 text-sm text-muted-foreground">Tidak ada barang terjual.</div>}
                  {soldItems.map((it) => (
                    <div key={it.product_id} className="flex items-center gap-2 px-4 py-2 border-t border-border text-sm">
                      <div className="flex-1 min-w-0"><div className="font-medium break-words">{it.name}{it.sold < 0 && <span className="ml-2 inline-flex items-center rounded bg-red-100 text-red-700 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide" data-testid={`item-discrepancy-${it.product_id}`}>Selisih {Math.abs(it.sold)}</span>}</div><div className="text-xs text-muted-foreground">{it.opening} · {it.restocked || 0} · {it.refilled} · {it.transferred_out || 0} · {it.closing}</div></div>
                      <div className={`w-16 text-right tabular-nums font-bold ${it.sold < 0 ? "text-red-600" : "text-green-700"}`}>{it.sold}</div>
                      <div className="w-24 text-right tabular-nums">{rp(it.omzet)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Dialog open={!!editDoc} onOpenChange={(o) => !o && setEditDoc(null)}>
        <DialogContent className="max-w-2xl w-[95vw] grid-cols-[minmax(0,1fr)] max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Koreksi Stok / Omzet — {editDoc?.branch_name} ({editDoc?.date})</DialogTitle></DialogHeader>
          {editDoc && (
            <>
              <div className="max-h-72 overflow-y-auto border border-border rounded-md">
                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk (Awal · Restok · Refill · Transfer)</span><span className="w-20 text-right">Sisa Fisik</span><span className="w-14 text-right">Terjual</span></div>
                {sortedItems(editDoc.items).map((it) => {
                  const s = it.opening + (it.restocked || 0) + it.refilled - (it.transferred_out || 0) - Number(editVals[it.product_id] || 0);
                  return (
                    <div key={it.product_id} className="flex items-center gap-2 px-3 py-2 border-t border-border">
                      <div className="flex-1 min-w-0"><div className="font-medium leading-tight break-words">{it.name}</div><div className="text-xs text-muted-foreground">{it.opening} · {it.restocked || 0} · {it.refilled} · {it.transferred_out || 0}</div></div>
                      <input data-testid={`audit-qty-${it.product_id}`} type="number" min="0" value={editVals[it.product_id] ?? ""} onChange={(e) => setEditVals({ ...editVals, [it.product_id]: e.target.value })} className="w-20 shrink-0 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                      <div className={`w-14 text-right tabular-nums font-semibold ${s > 0 ? "text-green-700" : s < 0 ? "text-red-600" : ""}`}>{s}</div>
                    </div>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div><label className="text-xs font-medium">Total Cash</label><MoneyInput data-testid="audit-cash" value={money.cash} onChange={(v) => setMoney({ ...money, cash: v })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Total QRIS</label><MoneyInput data-testid="audit-qris" value={money.qris} onChange={(v) => setMoney({ ...money, qris: v })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Bundling 25k (paket)</label><input data-testid="audit-b25" type="number" min="0" value={money.bundling_25} onChange={(e) => setMoney({ ...money, bundling_25: e.target.value })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Bundling 28k (paket)</label><input data-testid="audit-b29" type="number" min="0" value={money.bundling_29} onChange={(e) => setMoney({ ...money, bundling_29: e.target.value })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-xs font-medium">Diskon Partai (Rp)</label><MoneyInput data-testid="audit-partai" value={money.diskon_partai} onChange={(v) => setMoney({ ...money, diskon_partai: v })} className="mt-1 w-full h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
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
          <DialogFooter><button data-testid="save-audit-btn" onClick={saveEdit} disabled={saving} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Menyimpan..." : "Simpan & Hitung Ulang"}</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
