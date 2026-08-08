import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, rp } from "@/components/ui-kit";
import { Plus, PencilSimple, MagnifyingGlass, UploadSimple, Trash } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const empty = { name: "", sku_code: "", category: "", unit: "pcs", price: 0, cost_price: 0, min_stock: 0, active: true };

export default function Products() {
  const { isOwner } = useAuth();
  const [items, setItems] = useState([]);
  const [cats, setCats] = useState([]);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);

  const load = () => {
    api.get("/products", { params: { include_inactive: true } }).then((r) => {
      setItems(r.data);
      setCats([...new Set(r.data.map((p) => p.category).filter(Boolean))].sort());
    });
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!form.name.trim()) return toast.error("Nama produk wajib diisi");
    try {
      const payload = { ...form, price: Number(form.price) || 0, cost_price: Number(form.cost_price) || 0, min_stock: Number(form.min_stock) || 0, category: form.category || "Umum" };
      if (editId) await api.put(`/products/${editId}`, payload);
      else await api.post("/products", payload);
      toast.success(editId ? "Produk diperbarui" : "Produk ditambahkan");
      setOpen(false); setForm(empty); setEditId(null); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const openEdit = (p) => { setForm({ name: p.name, sku_code: p.sku_code, category: p.category, unit: p.unit, price: p.price, cost_price: p.cost_price || 0, min_stock: p.min_stock || 0, active: p.active }); setEditId(p.id); setOpen(true); };
  const openNew = () => { setForm(empty); setEditId(null); setOpen(true); };

  const [impOpen, setImpOpen] = useState(false);
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState([]);

  const doImport = async () => {
    if (!file) return toast.error("Pilih file Excel/CSV dulu");
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api.post("/products/import", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(`Import selesai: ${r.data.created} SKU baru, ${r.data.updated} diperbarui, ${r.data.skipped} dilewati`);
      setImpOpen(false); setFile(null); load();
    } catch (e) { toast.error(apiErr(e)); } finally { setImporting(false); }
  };

  const toggleOne = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const bulkDelete = async () => {
    if (!selected.length) return;
    if (!window.confirm(`Hapus ${selected.length} SKU terpilih? Tindakan ini permanen.`)) return;
    try {
      const r = await api.post("/products/bulk-delete", { ids: selected });
      toast.success(`${r.data.deleted} SKU dihapus`);
      setSelected([]); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const toggleAll = () => {
    const ids = filtered.map((p) => p.id);
    const all = ids.length > 0 && ids.every((id) => selected.includes(id));
    setSelected(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
  };

  const filtered = items.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) && (!cat || p.category === cat));

  return (
    <div>
      <PageHeader title="Produk / SKU" subtitle={`${items.length} SKU terdaftar. Tiap rasa/varian = SKU terpisah.`}
        action={<div className="flex items-center gap-2">
          {selected.length > 0 && <button data-testid="bulk-delete-btn" onClick={bulkDelete} className="h-10 px-4 rounded-md bg-red-600 text-white font-semibold flex items-center gap-2 hover:bg-red-700 transition-colors"><Trash size={18} weight="bold" /> Hapus ({selected.length})</button>}
          <button data-testid="import-sku-btn" onClick={() => setImpOpen(true)} className="h-10 px-4 rounded-md border border-border bg-white text-slate-700 font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors"><UploadSimple size={18} weight="bold" /> Import SKU</button>
          <button data-testid="add-product-btn" onClick={openNew} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(221,83%,45%)] transition-colors"><Plus size={18} weight="bold" /> Tambah Produk</button>
        </div>} />

      <div className="flex flex-wrap gap-3 mb-4">
        <div className="relative flex-1 max-w-sm min-w-[200px]">
          <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input data-testid="product-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-10 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        </div>
        <select data-testid="product-category-filter" value={cat} onChange={(e) => setCat(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none">
          <option value="">Semua Kategori</option>
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr><th className="px-4 py-3 w-10"><input type="checkbox" data-testid="select-all-products" checked={filtered.length > 0 && filtered.every((p) => selected.includes(p.id))} onChange={toggleAll} /></th><th className="text-left px-4 py-3">Nama Produk</th><th className="text-left px-4 py-3">Kategori</th>{isOwner && <th className="text-right px-4 py-3">Harga Beli</th>}<th className="text-right px-4 py-3">Harga Jual</th><th className="text-right px-4 py-3">Min</th><th className="text-left px-4 py-3">Satuan</th><th className="px-4 py-3"></th></tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.id} className={`border-t border-border hover:bg-slate-50 transition-colors ${selected.includes(p.id) ? "bg-blue-50/50" : ""}`} data-testid={`product-row-${p.id}`}>
                <td className="px-4 py-3"><input type="checkbox" data-testid={`select-product-${p.id}`} checked={selected.includes(p.id)} onChange={() => toggleOne(p.id)} /></td>
                <td className="px-4 py-3 font-medium">{p.name}</td>
                <td className="px-4 py-3"><span className="text-xs bg-slate-100 rounded px-2 py-1">{p.category || "Umum"}</span></td>
                {isOwner && <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{rp(p.cost_price)}</td>}
                <td className="px-4 py-3 text-right tabular-nums">{rp(p.price)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{p.min_stock || 0}</td>
                <td className="px-4 py-3">{p.unit}</td>
                <td className="px-4 py-3 text-right"><button onClick={() => openEdit(p)} data-testid={`edit-product-${p.id}`} className="text-primary hover:underline inline-flex items-center gap-1"><PencilSimple size={16} /> Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editId ? "Edit Produk" : "Tambah Produk"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Nama Produk / Varian</label><input data-testid="product-name-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="cth: Kopi Sachet - Mocha" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-sm font-medium">Kategori</label><input data-testid="product-category-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="cth: Minuman" list="cat-list" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /><datalist id="cat-list">{cats.map((c) => <option key={c} value={c} />)}</datalist></div>
              <div><label className="text-sm font-medium">Satuan</label><input data-testid="product-unit-input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {isOwner && <div><label className="text-sm font-medium">Harga Beli (Rp)</label><input data-testid="product-cost-input" type="number" min="0" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>}
              <div><label className="text-sm font-medium">Harga Jual (Rp)</label><input data-testid="product-price-input" type="number" min="0" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-sm font-medium">Kode SKU</label><input data-testid="product-sku-input" value={form.sku_code} onChange={(e) => setForm({ ...form, sku_code: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
              <div><label className="text-sm font-medium">Stok Minimum</label><input data-testid="product-min-input" type="number" min="0" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Produk aktif</label>
          </div>
          <DialogFooter><button data-testid="save-product-btn" onClick={save} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors">Simpan</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={impOpen} onOpenChange={setImpOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Import SKU dari Excel / CSV</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">Upload file dengan kolom: <b>SKU, NAMA PRODUK, SATUAN, HARGA BELI, HARGA JUAL, STOK MINIMUM</b> (opsional: Kategori). SKU yang sudah ada diperbarui, yang baru ditambahkan. Data langsung tersinkron ke semua form.</p>
            <input data-testid="import-file-input" type="file" accept=".csv,.xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] || null)} className="w-full text-sm border border-input rounded-md p-2 file:mr-3 file:rounded file:border-0 file:bg-primary file:text-white file:px-3 file:py-1.5 file:font-medium" />
            <a href="data:text/csv;charset=utf-8,SKU,NAMA PRODUK,SATUAN,HARGA BELI,HARGA JUAL,STOK MINIMUM,Kategori%0ASKU001,Contoh Produk A,pcs,4000,5000,10,Minuman%0ASKU002,Contoh Produk B,pcs,9000,12000,5,Makanan" download="template_sku.csv" className="text-primary text-xs hover:underline inline-block">Unduh template CSV</a>
          </div>
          <DialogFooter><button data-testid="import-submit-btn" onClick={doImport} disabled={importing} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors disabled:opacity-60">{importing ? "Mengimport..." : "Import Sekarang"}</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
