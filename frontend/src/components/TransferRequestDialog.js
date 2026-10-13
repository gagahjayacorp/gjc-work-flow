import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { rp } from "@/components/ui-kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export function TransferRequestDialog({ open, onOpenChange, onSaved }) {
  const [products, setProducts] = useState([]);
  const [avail, setAvail] = useState({});
  const [qty, setQty] = useState({});
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQty({}); setNote(""); setSearch("");
    api.get("/products").then((r) => setProducts(r.data));
    api.get("/transfers/available").then((r) => setAvail(r.data)).catch((e) => toast.error(apiErr(e)));
  }, [open]);

  const rows = products.filter((p) => (avail[p.id] || 0) > 0 && p.name.toLowerCase().includes(search.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const over = Object.entries(qty).some(([pid, v]) => Number(v) > (avail[pid] || 0));

  const submit = async () => {
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, qty: Number(v) }));
    if (items.length === 0) return toast.error("Isi minimal 1 qty transfer");
    if (over) return toast.error("Ada qty yang melebihi stok tersedia");
    setSaving(true);
    try {
      await api.post("/transfers", { note, items });
      toast.success("Transfer dikirim. Menunggu konfirmasi gudang.");
      onOpenChange(false); onSaved();
    } catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-[95vw] grid-cols-[minmax(0,1fr)]">
        <DialogHeader><DialogTitle>Transfer Stok ke Gudang</DialogTitle></DialogHeader>
        <div className="flex flex-wrap gap-2">
          <input data-testid="transfer-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari produk..." className="flex-1 min-w-[140px] h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <input data-testid="transfer-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (opsional)" className="flex-1 min-w-[140px] h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        </div>
        <div className="max-h-80 overflow-y-auto border border-border rounded-md">
          <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk (Tersedia)</span><span className="w-20 text-right">Qty Kirim</span></div>
          {rows.map((p) => {
            const bad = Number(qty[p.id] || 0) > (avail[p.id] || 0);
            return (
              <div key={p.id} className="flex items-center gap-2 px-3 py-2 border-t border-border">
                <div className="flex-1 min-w-0"><div className="font-medium leading-tight break-words">{p.name}</div><div className={`text-xs ${bad ? "text-red-600 font-semibold" : "text-muted-foreground"}`}>{rp(p.price)} · Tersedia: {avail[p.id] || 0}</div></div>
                <input data-testid={`transfer-qty-${p.id}`} type="number" min="0" max={avail[p.id] || 0} value={qty[p.id] || ""} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} className={`w-20 shrink-0 h-8 px-2 text-right rounded border focus:ring-2 focus:ring-primary focus:outline-none ${bad ? "border-red-400" : "border-input"}`} />
              </div>
            );
          })}
          {rows.length === 0 && <div className="px-3 py-8 text-center text-muted-foreground">Tidak ada stok tersedia untuk ditransfer.</div>}
        </div>
        <DialogFooter>
          <button data-testid="submit-transfer-btn" onClick={submit} disabled={saving || over} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Mengirim..." : "Kirim ke Gudang"}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
