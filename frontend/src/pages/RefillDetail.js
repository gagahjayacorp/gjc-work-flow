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
  const [correcting, setCorrecting] = useState(false);

  const load = () => api.get(`/refills/${id}`).then((res) => {
    setR(res.data);
    const v = {};
    res.data.items.forEach((it) => {
      if (res.data.status === "disputed") {
        v[it.product_id] = it.received_qty != null ? it.received_qty : (it.shipped_qty != null ? it.shipped_qty : it.requested_qty);
      } else {
        v[it.product_id] = it.shipped_qty != null ? it.shipped_qty : it.requested_qty;
      }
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
  const adminCanCorrect = isWarehouse && r.status === "completed";
  const editable = adminCanShip || staffCanReceive || correcting;
  const startCorrect = () => { const v = {}; r.items.forEach((it) => (v[it.product_id] = it.received_qty ?? it.shipped_qty ?? 0)); setVals(v); setCorrecting(true); };
  const doCorrect = async () => {
    const items = r.items.map((it) => ({ product_id: it.product_id, received_qty: Number(vals[it.product_id] || 0) }));
    try { await api.put(`/refills/${id}/correct`, { items, note }); toast.success("Koreksi disimpan, selisih dikembalikan ke stok gudang"); setCorrecting(false); setNote(""); load(); }
    catch (e) { toast.error(apiErr(e)); }
  };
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

      <div className="bg-white border border-border rounded-md mb-6 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider font-semibold"><span className="flex-1">Produk</span><span className="w-24 text-right">{editable ? (adminCanShip ? "Qty Kirim" : "Qty Diterima") : (showReceived ? "Diterima" : (showShipped ? "Dikirim" : "Diminta"))}</span></div>
        {[...r.items].sort((a, b) => (a.name || "").localeCompare(b.name || "")).map((it) => (
          <div key={it.product_id} className="flex items-center gap-2 px-4 py-2.5 border-t border-border">
            <div className="flex-1 min-w-0">
              <div className="font-medium leading-tight break-words">{it.name}</div>
              <div className="text-xs text-muted-foreground">Diminta {it.requested_qty}{showShipped ? ` · Dikirim ${it.shipped_qty ?? "-"}` : ""}{showReceived ? ` · Diterima ${it.received_qty ?? "-"}` : ""}</div>
            </div>
            {editable ? (
              <input data-testid={`qty-input-${it.product_id}`} type="number" min="0" value={vals[it.product_id] ?? ""} onChange={(e) => setVals({ ...vals, [it.product_id]: e.target.value })} className="w-24 shrink-0 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
            ) : (
              <div className={`w-24 shrink-0 text-right font-head font-bold tabular-nums ${showReceived && it.received_qty != null && it.received_qty !== it.shipped_qty ? "text-orange-600" : ""}`}>{showReceived && it.received_qty != null ? it.received_qty : (showShipped && it.shipped_qty != null ? it.shipped_qty : it.requested_qty)}</div>
            )}
          </div>
        ))}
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
      {adminCanCorrect && !correcting && (
        <div className="bg-white border border-border rounded-md p-5">
          <h3 className="font-head font-bold mb-1">Koreksi Barang Diterima</h3>
          <p className="text-sm text-muted-foreground mb-3">Perbaiki qty diterima jika ada salah input. Selisihnya otomatis dikembalikan ke stok gudang & disesuaikan di cabang.</p>
          <button data-testid="refill-correct-btn" onClick={startCorrect} className="h-10 px-5 rounded-md border border-border text-primary font-semibold hover:bg-red-50 transition-colors">Koreksi Qty</button>
        </div>
      )}
      {correcting && (
        <div className="bg-white border border-amber-300 rounded-md p-5">
          <h3 className="font-head font-bold mb-1">Mode Koreksi Aktif</h3>
          <p className="text-sm text-muted-foreground mb-3">Ubah angka di kolom Qty di atas, lalu simpan.</p>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan koreksi (opsional)" className="w-full h-10 px-3 mb-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <div className="flex gap-2">
            <button data-testid="refill-save-correct-btn" onClick={doCorrect} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan Koreksi</button>
            <button onClick={() => { setCorrecting(false); load(); }} className="h-10 px-5 rounded-md border border-border font-semibold hover:bg-slate-50 transition-colors">Batal</button>
          </div>
        </div>
      )}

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
