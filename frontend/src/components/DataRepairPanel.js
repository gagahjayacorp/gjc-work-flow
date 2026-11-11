import { useState } from "react";
import api, { apiErr } from "@/lib/api";
import { rp } from "@/components/ui-kit";
import { Wrench } from "@phosphor-icons/react";
import { toast } from "sonner";

const TOTAL_LABELS = { total_sold: "Terjual", total_omzet: "Omzet Real", total_omzet_system: "Omzet System", total_hpp: "Total HPP", total_gross_profit: "Gross Profit", net_profit: "Net Profit", selisih: "Selisih" };

function RecomputeResult({ res }) {
  return (
    <div className="mt-3 space-y-3" data-testid="recompute-result">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        {Object.entries(res.totals).map(([k, v]) => (
          <div key={k} className="border border-border rounded p-2"><div className="text-muted-foreground">{TOTAL_LABELS[k]}</div><div className="tabular-nums">{k === "total_sold" ? v.before : rp(v.before)} → <b className={v.before !== v.after ? "text-amber-700" : ""}>{k === "total_sold" ? v.after : rp(v.after)}</b></div></div>
        ))}
      </div>
      <div className="max-h-64 overflow-y-auto border border-border rounded text-xs">
        <div className="flex gap-2 px-2 py-1.5 bg-slate-50 font-semibold sticky top-0"><span className="flex-1">Produk ({res.diffs.length} berubah)</span><span className="w-20 text-right">Awal</span><span className="w-20 text-right">Restok</span><span className="w-20 text-right">Terjual</span></div>
        {res.diffs.map((d) => (
          <div key={d.product_id} className="flex gap-2 px-2 py-1 border-t border-border tabular-nums"><span className="flex-1 min-w-0 break-words">{d.name}</span><span className="w-20 text-right">{d.opening_before}→{d.opening_after}</span><span className="w-20 text-right">{d.restocked_before}→{d.restocked_after}</span><span className="w-20 text-right">{d.sold_before}→{d.sold_after}</span></div>
        ))}
        {res.diffs.length === 0 && <div className="px-2 py-4 text-center text-muted-foreground">Tidak ada perubahan per produk.</div>}
      </div>
    </div>
  );
}

function RecomputeRow({ c, onDone }) {
  const [reread, setReread] = useState(false);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (apply) => {
    setBusy(true);
    try {
      const r = await api.post(`/admin/closings/${c.id}/recompute`, { reread_opening: reread }, { params: { apply } });
      setRes(r.data);
      if (apply) { toast.success("Closing dihitung ulang"); setRes(null); onDone(); }
    } catch (e) { toast.error(apiErr(e)); } finally { setBusy(false); }
  };
  return (
    <div className="border border-border rounded-md p-3" data-testid={`recompute-row-${c.id}`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[160px]"><div className="font-semibold text-sm">{c.branch_name}</div><div className="text-xs text-muted-foreground">{c.created_by} • {new Date(c.created_at).toLocaleString("id-ID")}{c.recomputed_at ? ` • dihitung ulang ${new Date(c.recomputed_at).toLocaleString("id-ID")}` : ""}</div></div>
        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" data-testid={`recompute-reread-${c.id}`} checked={reread} onChange={(e) => { setReread(e.target.checked); setRes(null); }} /> Baca ulang Stok Awal</label>
        <button data-testid={`recompute-preview-${c.id}`} disabled={busy} onClick={() => run(false)} className="h-8 px-3 rounded-md border border-border text-sm font-medium hover:bg-slate-50 disabled:opacity-60">Lihat Dulu</button>
        {res && <button data-testid={`recompute-apply-${c.id}`} disabled={busy} onClick={() => run(true)} className="h-8 px-3 rounded-md bg-primary text-white text-sm font-semibold disabled:opacity-60">Terapkan</button>}
      </div>
      {res && <RecomputeResult res={res} />}
    </div>
  );
}

function ReconcileSection() {
  const [rid, setRid] = useState("");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (apply) => {
    setBusy(true);
    try {
      const r = await api.post(`/admin/restocks/${rid.trim()}/reconcile`, null, { params: { apply } });
      if (apply) { toast.success("Stok cabang direkonsiliasi"); setRes(null); setRid(""); } else setRes(r.data);
    } catch (e) { toast.error(apiErr(e)); setRes(null); } finally { setBusy(false); }
  };
  return (
    <div className="border border-border rounded-md p-3">
      <div className="font-semibold text-sm mb-2">Rekonsiliasi Stok Cabang dari Koreksi Restok</div>
      <div className="flex flex-wrap gap-2">
        <input data-testid="reconcile-restock-id" value={rid} onChange={(e) => { setRid(e.target.value); setRes(null); }} placeholder="ID restok (min. 6 karakter)" className="flex-1 min-w-[180px] h-8 px-3 rounded-md border border-input text-sm" />
        <button data-testid="reconcile-preview-btn" disabled={busy || rid.trim().length < 6} onClick={() => run(false)} className="h-8 px-3 rounded-md border border-border text-sm font-medium hover:bg-slate-50 disabled:opacity-60">Lihat Dulu</button>
        {res && <button data-testid="reconcile-apply-btn" disabled={busy} onClick={() => run(true)} className="h-8 px-3 rounded-md bg-primary text-white text-sm font-semibold disabled:opacity-60">Terapkan</button>}
      </div>
      {res && (
        <div className="mt-3 text-xs" data-testid="reconcile-result">
          <div className="text-muted-foreground mb-2">{res.restock.branch_name} • closing {res.closing.date} ({res.closing.created_by}) • dikoreksi {new Date(res.restock.corrected_at).toLocaleString("id-ID")}</div>
          <div className="max-h-64 overflow-y-auto border border-border rounded">
            <div className="flex gap-2 px-2 py-1.5 bg-slate-50 font-semibold sticky top-0"><span className="flex-1">Produk ({res.rows.length})</span><span className="w-16 text-right">Kembali</span><span className="w-24 text-right">Stok Cabang</span></div>
            {res.rows.map((r) => (
              <div key={r.product_id} className="flex gap-2 px-2 py-1 border-t border-border tabular-nums"><span className="flex-1 min-w-0 break-words">{r.name}</span><span className="w-16 text-right">{r.skipped_reclosed ? "-" : `+${r.delta}`}</span><span className="w-24 text-right">{r.skipped_reclosed ? <span className="text-muted-foreground">sudah closing ulang</span> : `${r.stock_before}→${r.stock_after}`}</span></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function DataRepairPanel({ closings, onDone }) {
  const [open, setOpen] = useState(false);
  const list = closings.filter((c) => !c.synthetic);
  return (
    <div className="bg-white border border-border rounded-md mb-4" data-testid="data-repair-panel">
      <button data-testid="data-repair-toggle" onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-4 py-3 text-left font-semibold"><Wrench size={18} /> Perbaikan Data <span className="text-xs font-normal text-muted-foreground">(hitung ulang closing dari data restok & rekonsiliasi stok)</span></button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          {list.map((c) => <RecomputeRow key={c.id} c={c} onDone={onDone} />)}
          {list.length === 0 && <div className="text-sm text-muted-foreground">Tidak ada closing pada tanggal ini.</div>}
          <ReconcileSection />
        </div>
      )}
    </div>
  );
}
