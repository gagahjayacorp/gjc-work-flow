import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatusBadge } from "@/components/ui-kit";
import { Plus, ArrowUUpLeft } from "@phosphor-icons/react";
import { toast } from "sonner";
import { TransferRequestDialog } from "@/components/TransferRequestDialog";
import { TransferDetailDialog } from "@/components/TransferDetailDialog";

const FILTERS = [["", "Semua"], ["pending", "Menunggu Gudang"], ["completed", "Selesai"], ["rejected", "Ditolak"], ["cancelled", "Dibatalkan"]];

export default function TransferPage() {
  const { isWarehouse } = useAuth();
  const [list, setList] = useState([]);
  const [filter, setFilter] = useState("");
  const [openNew, setOpenNew] = useState(false);
  const [detail, setDetail] = useState(null);

  const load = () => api.get("/transfers", { params: filter ? { status: filter } : {} }).then((r) => setList(r.data)).catch((e) => toast.error(apiErr(e)));
  useEffect(() => { load(); }, [filter]);

  return (
    <div>
      <PageHeader title="Transfer ke Gudang" subtitle={isWarehouse ? "Konfirmasi barang yang dikirim cabang kembali ke gudang." : "Kirim stok cabang kembali ke gudang. Stok baru berpindah setelah gudang konfirmasi terima."}
        action={!isWarehouse && <button data-testid="new-transfer-btn" onClick={() => setOpenNew(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Buat Transfer</button>} />
      <div className="flex flex-wrap gap-2 mb-4">
        {FILTERS.map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} data-testid={`transfer-filter-${v || "all"}`} className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${filter === v ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>{l}</button>
        ))}
      </div>
      <div className="space-y-3">
        {list.map((t) => (
          <button key={t.id} onClick={() => setDetail(t)} data-testid={`transfer-${t.id}`} className="w-full text-left bg-white border border-border rounded-md p-4 hover:shadow-sm hover:-translate-y-[1px] transition-transform flex items-center gap-4">
            <span className="h-10 w-10 rounded-md bg-sky-50 text-sky-700 flex items-center justify-center shrink-0"><ArrowUUpLeft size={20} weight="bold" /></span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold">{t.branch_name}</span><StatusBadge status={t.status} />{t.has_discrepancy && <span data-testid={`transfer-diff-badge-${t.id}`} className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-100 text-orange-800">Ada Selisih</span>}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{t.items.length} SKU • {t.items.reduce((s, i) => s + i.qty, 0)} pcs • oleh {t.created_by} • {new Date(t.created_at).toLocaleString("id-ID")}</div>
            </div>
          </button>
        ))}
        {list.length === 0 && <div data-testid="transfer-empty" className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada transfer.</div>}
      </div>
      <TransferRequestDialog open={openNew} onOpenChange={setOpenNew} onSaved={load} />
      <TransferDetailDialog transfer={detail} onClose={() => setDetail(null)} onChanged={() => { setDetail(null); load(); }} isWarehouse={isWarehouse} />
    </div>
  );
}
