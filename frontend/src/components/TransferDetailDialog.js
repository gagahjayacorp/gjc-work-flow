import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { StatusBadge } from "@/components/ui-kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export function TransferDetailDialog({ transfer: t, onClose, onChanged, isWarehouse }) {
  const [recv, setRecv] = useState({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!t) return;
    const m = {}; t.items.forEach((i) => { m[i.product_id] = i.received_qty ?? i.qty; });
    setRecv(m); setNote("");
  }, [t]);

  if (!t) return null;
  const pending = t.status === "pending";
  const canAct = pending && isWarehouse;

  const run = async (fn, msg) => {
    setBusy(true);
    try { await fn(); toast.success(msg); onChanged(); } catch (e) { toast.error(apiErr(e)); } finally { setBusy(false); }
  };
  const confirm = () => run(() => api.put(`/transfers/${t.id}/confirm`, { note, items: t.items.map((i) => ({ product_id: i.product_id, received_qty: Number(recv[i.product_id]) || 0 })) }), "Transfer dikonfirmasi. Stok gudang bertambah.");
  const reject = () => { if (!note.trim()) return toast.error("Isi alasan penolakan di kolom catatan"); run(() => api.put(`/transfers/${t.id}/reject`, { note }), "Transfer ditolak"); };
  const cancel = () => run(() => api.put(`/transfers/${t.id}/cancel`), "Transfer dibatalkan");

  return (
    <Dialog open={!!t} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl w-[95vw] grid-cols-[minmax(0,1fr)]" data-testid="transfer-detail-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 flex-wrap">Transfer {t.branch_name} <StatusBadge status={t.status} /></DialogTitle></DialogHeader>
        <div className="text-xs text-muted-foreground">Dibuat {t.created_by} • {new Date(t.created_at).toLocaleString("id-ID")}{t.confirmed_by ? ` • Dikonfirmasi ${t.confirmed_by}` : ""}{t.note ? ` • Catatan: ${t.note}` : ""}{t.reject_note ? ` • Alasan tolak: ${t.reject_note}` : ""}</div>
        <div className="max-h-80 overflow-y-auto border border-border rounded-md">
          <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk</span><span className="w-16 text-right">Kirim</span><span className="w-20 text-right">Diterima</span><span className="w-14 text-right">Selisih</span></div>
          {t.items.map((i) => {
            const r = canAct ? Number(recv[i.product_id]) || 0 : i.received_qty;
            const diff = r == null ? null : r - i.qty;
            return (
              <div key={i.product_id} className="flex items-center gap-2 px-3 py-2 border-t border-border text-sm">
                <span className="flex-1 min-w-0 font-medium break-words">{i.name}</span>
                <span className="w-16 text-right">{i.qty}</span>
                {canAct ? <input data-testid={`transfer-recv-${i.product_id}`} type="number" min="0" value={recv[i.product_id] ?? ""} onChange={(e) => setRecv({ ...recv, [i.product_id]: e.target.value })} className="w-20 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /> : <span className="w-20 text-right">{i.received_qty ?? "-"}</span>}
                <span data-testid={`transfer-diff-${i.product_id}`} className={`w-14 text-right font-semibold ${diff ? "text-orange-600" : "text-slate-400"}`}>{diff == null ? "-" : diff > 0 ? `+${diff}` : diff}</span>
              </div>
            );
          })}
        </div>
        {canAct && <input data-testid="transfer-action-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (wajib jika menolak)" className="w-full h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />}
        <DialogFooter className="gap-2">
          {canAct && <button data-testid="reject-transfer-btn" onClick={reject} disabled={busy} className="h-10 px-4 rounded-md border border-red-200 text-red-600 font-semibold hover:bg-red-50 transition-colors disabled:opacity-60">Tolak</button>}
          {canAct && <button data-testid="confirm-transfer-btn" onClick={confirm} disabled={busy} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">Konfirmasi Terima</button>}
          {pending && !isWarehouse && <button data-testid="cancel-transfer-btn" onClick={cancel} disabled={busy} className="h-10 px-4 rounded-md border border-red-200 text-red-600 font-semibold hover:bg-red-50 transition-colors disabled:opacity-60">Batalkan Transfer</button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
