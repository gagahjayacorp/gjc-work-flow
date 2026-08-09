import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { StatusBadge } from "@/components/ui-kit";
import { ArrowLeft, PaperPlaneRight, CheckCircle, WarningCircle, XCircle, ClockCounterClockwise } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function RefillDetail() {
  const { id } = useParams();
  const { isWarehouse } = useAuth();
  const nav = useNavigate();
  const [r, setR] = useState(null);
  const [vals, setVals] = useState({});
  const [note, setNote] = useState("");

  const load = () => api.get(`/refills/${id}`).then((res) => {
    setR(res.data);
    const v = {};
    res.data.items.forEach((it) => {
      v[it.product_id] = it.shipped_qty != null ? it.shipped_qty : it.requested_qty;
    });
    setVals(v);
  });
  useEffect(() => { load(); }, [id]);

  if (!r) return <div className="text-muted-foreground">Memuat...</div>;

  const doShip = async () => {
    const items = r.items.map((it) => ({ product_id: it.product_id, shipped_qty: Number(vals[it.product_id] || 0) }));
    try { await api.put(`/refills/${id}/ship`, { note, items }); toast.success("Barang dikirim untuk serah terima"); setNote(""); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };
  const doReject = async () => {
    try { await api.put(`/refills/${id}/reject`); toast.success("Request ditolak"); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };
  const doReceive = async (action) => {
    const items = r.items.map((it) => ({ product_id: it.product_id, received_qty: Number(vals[it.product_id] || 0) }));
    if (action === "dispute" && !note.trim()) return toast.error("Isi catatan ketidaksesuaian dulu");
    try {
      await api.put(`/refills/${id}/receive`, { action, note, items });
      toast.success(action === "confirm" ? "Serah terima selesai, stok cabang bertambah" : "Ketidaksesuaian dilaporkan ke gudang");
      setNote(""); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  // determine editable qty column
  const adminCanShip = isWarehouse && (r.status === "pending" || r.status === "disputed");
  const staffCanReceive = !isWarehouse && r.status === "shipped";
  const showShipped = ["shipped", "disputed", "completed"].includes(r.status);
  const showReceived = ["disputed", "completed"].includes(r.status);

  return (
    <div className="max-w-4xl">
      <button onClick={() => nav("/refills")} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-slate-900 mb-4 transition-colors" data-testid="back-btn"><ArrowLeft size={16} /> Kembali</button>

      <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
        <h1 className="font-head text-3xl font-extrabold tracking-tight">{r.branch_name}</h1>
        <StatusBadge status={r.status} />
      </div>
      <p className="text-sm text-muted-foreground mb-6">Diajukan oleh {r.created_by} • {new Date(r.created_at).toLocaleString("id-ID")}{r.note ? ` • "${r.note}"` : ""}</p>

      <div className="bg-white border border-border rounded-md overflow-x-auto mb-6">
        <table className="w-full text-sm min-w-[480px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-3">Produk</th>
              <th className="text-right px-4 py-3">Diminta</th>
              {showShipped && <th className="text-right px-4 py-3">Dikirim</th>}
              {(showReceived) && <th className="text-right px-4 py-3">Diterima</th>}
              {(adminCanShip || staffCanReceive) && <th className="text-right px-4 py-3 w-32">{adminCanShip ? "Qty Kirim" : "Qty Diterima"}</th>}
            </tr>
          </thead>
          <tbody>
            {r.items.map((it) => (
              <tr key={it.product_id} className="border-t border-border">
                <td className="px-4 py-2.5 font-medium">{it.name}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{it.requested_qty}</td>
                {showShipped && <td className="px-4 py-2.5 text-right tabular-nums">{it.shipped_qty ?? "-"}</td>}
                {showReceived && <td className={`px-4 py-2.5 text-right tabular-nums ${it.received_qty != null && it.received_qty !== it.shipped_qty ? "text-orange-600 font-semibold" : ""}`}>{it.received_qty ?? "-"}</td>}
                {(adminCanShip || staffCanReceive) && (
                  <td className="px-4 py-2.5 text-right">
                    <input data-testid={`qty-input-${it.product_id}`} type="number" min="0" value={vals[it.product_id] ?? ""} onChange={(e) => setVals({ ...vals, [it.product_id]: e.target.value })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Action panels */}
      {adminCanShip && (
        <div className="bg-white border border-border rounded-md p-5">
          <h3 className="font-head font-bold mb-1">{r.status === "disputed" ? "Adjust & Kirim Ulang" : "Kirim ke Cabang (Serah Terima)"}</h3>
          <p className="text-sm text-muted-foreground mb-3">Sesuaikan qty kirim jika stok gudang kurang. Stok belum dipotong sampai cabang konfirmasi.</p>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (opsional)" className="w-full h-10 px-3 mb-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <div className="flex gap-2">
            <button data-testid="ship-btn" onClick={doShip} className="h-10 px-5 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><PaperPlaneRight size={18} weight="bold" /> Kirim Barang</button>
            {r.status === "pending" && <button data-testid="reject-btn" onClick={doReject} className="h-10 px-5 rounded-md border border-border text-red-600 font-semibold flex items-center gap-2 hover:bg-red-50 transition-colors"><XCircle size={18} weight="bold" /> Tolak</button>}
          </div>
        </div>
      )}

      {staffCanReceive && (
        <div className="bg-white border border-border rounded-md p-5">
          <h3 className="font-head font-bold mb-1">Cek & Konfirmasi Barang Sampai</h3>
          <p className="text-sm text-muted-foreground mb-3">Isi qty barang yang benar-benar sampai. Kalau sesuai, konfirmasi. Kalau ada selisih, laporkan ke gudang.</p>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (wajib jika ada selisih)" className="w-full h-10 px-3 mb-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <div className="flex gap-2">
            <button data-testid="confirm-btn" onClick={() => doReceive("confirm")} className="h-10 px-5 rounded-md bg-[hsl(142,71%,35%)] text-white font-semibold flex items-center gap-2 hover:bg-[hsl(142,71%,30%)] transition-colors"><CheckCircle size={18} weight="bold" /> Barang Sesuai, Konfirmasi</button>
            <button data-testid="dispute-btn" onClick={() => doReceive("dispute")} className="h-10 px-5 rounded-md border border-border text-orange-600 font-semibold flex items-center gap-2 hover:bg-orange-50 transition-colors"><WarningCircle size={18} weight="bold" /> Ada Selisih</button>
          </div>
        </div>
      )}

      {!adminCanShip && !staffCanReceive && r.status !== "completed" && r.status !== "rejected" && (
        <div className="bg-slate-50 border border-border rounded-md p-5 text-sm text-muted-foreground">
          {r.status === "pending" && "Menunggu admin gudang memproses & mengirim barang."}
          {r.status === "shipped" && "Menunggu cabang mengecek & konfirmasi barang sampai."}
          {r.status === "disputed" && "Menunggu admin gudang menyesuaikan data & kirim ulang."}
        </div>
      )}

      {/* History */}
      <div className="mt-6">
        <h3 className="font-head font-bold mb-3 flex items-center gap-2"><ClockCounterClockwise size={18} /> Riwayat Proses</h3>
        <div className="space-y-2">
          {(r.history || []).map((h, i) => (
            <div key={i} className="flex items-center gap-3 text-sm bg-white border border-border rounded-md px-4 py-2.5">
              <StatusBadge status={h.status} />
              <span className="text-muted-foreground">{h.by} • {new Date(h.at).toLocaleString("id-ID")}</span>
              {h.note && <span className="text-slate-600 italic">"{h.note}"</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
