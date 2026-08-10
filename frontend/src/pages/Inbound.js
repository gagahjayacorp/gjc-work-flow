import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader } from "@/components/ui-kit";
import { Plus, Truck, PencilSimple } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const SLOP_PER = 10;
const pcsOf = (slop) => Math.round((Number(slop) || 0) * SLOP_PER);

export default function Inbound() {
  const [list, setList] = useState([]);
  const [products, setProducts] = useState([]);
  const [open, setOpen] = useState(false);
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [qty, setQty] = useState({});
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState(null); // inbound being corrected
  const [editQty, setEditQty] = useState({});
  const [editSearch, setEditSearch] = useState("");

  const load = () => api.get("/inbounds").then((r) => setList(r.data));
  useEffect(() => { load(); api.get("/products").then((r) => setProducts(r.data)); }, []);

  const submit = async () => {
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, qty: Number(v) }));
    if (!supplier.trim()) return toast.error("Nama supplier wajib diisi");
    if (items.length === 0) return toast.error("Isi minimal 1 barang");
    try {
      await api.post("/inbounds", { supplier, note, items });
      toast.success("Barang masuk dicatat, stok gudang bertambah");
      setOpen(false); setSupplier(""); setNote(""); setQty({}); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const openEdit = (r) => {
    const m = {};
    r.items.forEach((it) => { m[it.product_id] = it.qty; });
    setEditQty(m); setEditSearch(""); setEdit(r);
  };

  const saveEdit = async () => {
    const items = Object.entries(editQty).filter(([, v]) => v !== "" && v != null).map(([product_id, v]) => ({ product_id, qty: Number(v) }));
    try {
      await api.put(`/inbounds/${edit.id}/correct`, { items });
      toast.success("Barang masuk dikoreksi, stok gudang disesuaikan");
      setEdit(null); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const filteredProducts = products
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const editProducts = products
    .filter((p) => p.name.toLowerCase().includes(editSearch.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div>
      <PageHeader title="Barang Masuk" subtitle="Pencatatan barang dari supplier ke gudang utama. 1 slop = 10 bks (boleh pecahan, mis. 1,5 = 15 bks)."
        action={<button data-testid="add-inbound-btn" onClick={() => setOpen(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Catat Barang Masuk</button>} />

      <div className="space-y-3">
        {list.map((r) => (
          <div key={r.id} className="bg-white border border-border rounded-md p-5" data-testid={`inbound-${r.id}`}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 rounded-md bg-blue-50 text-primary flex items-center justify-center"><Truck size={20} weight="bold" /></span>
                <div>
                  <div className="font-semibold flex items-center gap-2">{r.supplier}{r.corrected_by && <span className="text-[10px] bg-amber-100 text-amber-700 rounded px-1.5 py-0.5">dikoreksi</span>}</div>
                  <div className="text-xs text-muted-foreground">{r.date} • oleh {r.created_by}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">{r.items.length} jenis barang</span>
                <button data-testid={`correct-inbound-${r.id}`} onClick={() => openEdit(r)} className="h-8 px-3 rounded-md border border-border text-sm font-medium flex items-center gap-1.5 hover:bg-slate-50 transition-colors"><PencilSimple size={15} weight="bold" /> Koreksi</button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {r.items.map((it, i) => <span key={i} className="text-xs bg-slate-100 rounded px-2 py-1">{it.name} <b className="tabular-nums">{it.qty} slop = +{it.pcs} bks</b></span>)}
            </div>
          </div>
        ))}
        {list.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada catatan barang masuk.</div>}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Catat Barang Masuk</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-sm font-medium">Supplier</label><input data-testid="supplier-input" value={supplier} onChange={(e) => setSupplier(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Catatan</label><input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari produk..." className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <div className="max-h-72 overflow-y-auto border border-border rounded-md">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2 w-28">Qty (slop)</th><th className="text-right px-3 py-2 w-20">= bks</th></tr></thead>
              <tbody>
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="border-t border-border">
                    <td className="px-3 py-1.5">{p.name}</td>
                    <td className="px-3 py-1.5 text-right"><input data-testid={`inbound-qty-${p.id}`} type="number" min="0" step="0.5" value={qty[p.id] || ""} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{qty[p.id] ? `+${pcsOf(qty[p.id])}` : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter><button data-testid="save-inbound-btn" onClick={submit} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan & Tambah Stok</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Koreksi Barang Masuk{edit ? ` — ${edit.supplier}` : ""}</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground -mt-2">Ubah qty (slop). Selisih otomatis disesuaikan ke stok gudang. Set 0 untuk menghapus barang.</p>
          <input value={editSearch} onChange={(e) => setEditSearch(e.target.value)} placeholder="Cari produk..." className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <div className="max-h-72 overflow-y-auto border border-border rounded-md">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2 w-28">Qty (slop)</th><th className="text-right px-3 py-2 w-20">= bks</th></tr></thead>
              <tbody>
                {editProducts.map((p) => (
                  <tr key={p.id} className={`border-t border-border ${editQty[p.id] != null && editQty[p.id] !== "" ? "bg-amber-50" : ""}`}>
                    <td className="px-3 py-1.5">{p.name}</td>
                    <td className="px-3 py-1.5 text-right"><input data-testid={`edit-inbound-qty-${p.id}`} type="number" min="0" step="0.5" value={editQty[p.id] ?? ""} onChange={(e) => setEditQty({ ...editQty, [p.id]: e.target.value })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{editQty[p.id] ? `+${pcsOf(editQty[p.id])}` : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter><button data-testid="save-edit-inbound-btn" onClick={saveEdit} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan Koreksi</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
