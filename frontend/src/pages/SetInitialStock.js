import { useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import { PageHeader } from "@/components/ui-kit";
import { readStockRows } from "@/lib/excel";
import { MagnifyingGlass, FloppyDisk, UploadSimple, WarningCircle, ListChecks } from "@phosphor-icons/react";
import { toast } from "sonner";
import { findUnloadedProducts, scrollToInput } from "@/lib/productCheck";

export default function SetInitialStock() {
  const [branches, setBranches] = useState([]);
  const [target, setTarget] = useState("warehouse");
  const [rows, setRows] = useState([]);
  const [qty, setQty] = useState({});
  const [q, setQ] = useState("");
  const [mode, setMode] = useState("manual");
  const [parsed, setParsed] = useState(null);
  const [saving, setSaving] = useState(false);
  const [listError, setListError] = useState("");
  const [showMissing, setShowMissing] = useState(false);
  const reqRef = useRef(0);

  useEffect(() => { api.get("/branches").then((r) => setBranches(r.data)); }, []);

  const loadStock = () => {
    const url = target === "warehouse" ? "/warehouse/stock" : `/branch-stock/${target}`;
    setListError(""); setShowMissing(false); setRows([]); setQty({}); setParsed(null);
    const req = ++reqRef.current;
    api.get(url).then((r) => {
      if (req !== reqRef.current) return;
      setRows(r.data);
      const m = {}; r.data.forEach((x) => (m[x.product_id] = x.qty));
      setQty(m); setParsed(null);
    }).catch(() => { if (req !== reqRef.current) return; setRows([]); setListError("Daftar produk gagal dimuat (koneksi terputus atau sesi habis). Refresh halaman sebelum menyimpan."); });
  };
  useEffect(() => { loadStock(); /* eslint-disable-next-line */ }, [target]);

  const targetLabel = target === "warehouse" ? "Gudang Pusat" : (branches.find((b) => b.id === target)?.name || "Cabang");

  const postSetInitial = async (items) => {
    try {
      return await api.post("/stock/set-initial", { target, items });
    } catch (e) {
      if (e?.response?.status === 409) {
        if (window.confirm(e.response.data.detail)) {
          return await api.post("/stock/set-initial", { target, items, confirm: true });
        }
        return null;
      }
      throw e;
    }
  };

  const ensureComplete = async () => {
    if (listError) { toast.error(listError); return false; }
    try {
      const unloaded = await findUnloadedProducts(rows.map((r) => r.product_id));
      if (unloaded.length > 0) {
        const msg = `Ada ${unloaded.length} produk aktif yang belum tampil di form (${unloaded.slice(0, 3).map((p) => p.name).join(", ")}${unloaded.length > 3 ? ", ..." : ""}). Refresh halaman lalu isi produk tersebut.`;
        setListError(msg); toast.error(msg); return false;
      }
    } catch (e) { toast.error("Tidak bisa memeriksa daftar produk (koneksi terputus atau sesi habis). Refresh halaman lalu coba lagi."); return false; }
    return true;
  };

  const saveManual = async () => {
    const missing = [...rows].filter((r) => qty[r.product_id] === "" || qty[r.product_id] == null);
    if (missing.length > 0) {
      setShowMissing(true); setQ("");
      scrollToInput(`sis-qty-${missing[0].product_id}`);
      return toast.error(`Masih ada ${missing.length} produk yang belum diisi. Isi semua produk aktif (isi 0 jika kosong) sebelum menyimpan.`);
    }
    setSaving(true);
    try {
      if (!(await ensureComplete())) return;
      const items = rows.map((r) => ({ product_id: r.product_id, qty: Number(qty[r.product_id]) }));
      const res = await postSetInitial(items);
      if (!res) return;
      toast.success(`Stok awal ${targetLabel} tersimpan (${res.data.updated} SKU)`);
      loadStock();
    } catch (e) { toast.error(e?.response?.data?.detail || "Gagal menyimpan"); } finally { setSaving(false); }
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setParsed(null);
    try {
      const parsedRows = await readStockRows(file);
      if (!parsedRows.length) return toast.error("File kosong / format tidak dikenali");
      const byName = {}; rows.forEach((r) => (byName[r.name.toLowerCase().trim()] = r));
      const matched = []; const unmatched = [];
      parsedRows.forEach((pr) => {
        const p = byName[pr.name.toLowerCase().trim()];
        if (p) matched.push({ product_id: p.product_id, name: p.name, qty: pr.qty });
        else unmatched.push(pr.name);
      });
      setParsed({ matched, unmatched });
      toast.success(`${matched.length} SKU cocok, ${unmatched.length} tidak cocok`);
    } catch (err) { toast.error("Gagal membaca file Excel"); }
  };

  const importMissing = parsed ? rows.filter((r) => !parsed.matched.some((m) => m.product_id === r.product_id && m.qty != null)) : [];

  const saveImport = async () => {
    if (!parsed?.matched?.length) return;
    if (importMissing.length > 0) return toast.error(`File belum memuat ${importMissing.length} produk aktif. Lengkapi file Excel (isi 0 jika kosong) lalu upload ulang.`);
    setSaving(true);
    try {
      if (!(await ensureComplete())) return;
      const items = parsed.matched.map((m) => ({ product_id: m.product_id, qty: m.qty }));
      const res = await postSetInitial(items);
      if (!res) return;
      toast.success(`Stok awal ${targetLabel} tersimpan dari Excel (${res.data.updated} SKU)`);
      loadStock();
    } catch (e) { toast.error(e?.response?.data?.detail || "Gagal menyimpan"); } finally { setSaving(false); }
  };

  const filtered = rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader title="Set Stok Awal" subtitle="Isi stok live Gudang/Cabang dari nol tanpa alur Restok. Menimpa stok saat ini, tidak membuat dokumen." />

      <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-md px-4 py-2.5 mb-4 text-sm flex items-start gap-2">
        <WarningCircle size={18} className="mt-0.5 shrink-0" /> Menyimpan akan <b className="mx-1">menimpa</b> stok live {targetLabel} sesuai angka di bawah. Gunakan hanya saat reset/inisialisasi data.
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <select data-testid="target-select" value={target} onChange={(e) => setTarget(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none">
          <option value="warehouse">Gudang Pusat</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <div className="flex rounded-md border border-border overflow-hidden">
          <button data-testid="mode-manual" onClick={() => setMode("manual")} className={`h-10 px-4 text-sm font-semibold transition-colors ${mode === "manual" ? "bg-primary text-white" : "bg-white hover:bg-slate-50"}`}>Manual per SKU</button>
          <button data-testid="mode-import" onClick={() => setMode("import")} className={`h-10 px-4 text-sm font-semibold transition-colors ${mode === "import" ? "bg-primary text-white" : "bg-white hover:bg-slate-50"}`}>Import Excel</button>
        </div>
      </div>

      {listError && (
        <div data-testid="sis-list-error" className="bg-red-50 border border-red-200 text-red-700 rounded-md px-4 py-3 mb-4 text-sm flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[200px]">{listError}</span>
          <button data-testid="sis-reload-btn" onClick={() => window.location.reload()} className="h-9 px-4 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors">Refresh Halaman</button>
        </div>
      )}

      {mode === "manual" && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <div className="relative flex-1 max-w-sm">
              <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input data-testid="sis-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-10 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
            <button data-testid="save-manual-btn" onClick={saveManual} disabled={saving || !!listError} className="h-10 px-5 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60"><FloppyDisk size={18} weight="bold" /> {saving ? "Menyimpan..." : "Simpan Semua"}</button>
          </div>
          <div className="bg-white border border-border rounded-md overflow-hidden max-h-[65vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider sticky top-0"><tr><th className="text-left px-4 py-3">Produk</th><th className="text-right px-4 py-3 w-32">Qty Stok</th></tr></thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.product_id} className="border-t border-border hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-2 font-medium">{r.name}</td>
                    <td className="px-4 py-2 text-right">
                      <input data-testid={`sis-qty-${r.product_id}`} type="number" min="0" value={qty[r.product_id] ?? ""} onChange={(e) => setQty({ ...qty, [r.product_id]: e.target.value })} className={`w-24 h-9 px-2 text-right rounded border focus:ring-2 focus:ring-primary focus:outline-none tabular-nums ${showMissing && (qty[r.product_id] === "" || qty[r.product_id] == null) ? "border-red-500 bg-red-50" : "border-input"}`} />
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && <tr><td colSpan={2} className="px-4 py-10 text-center text-muted-foreground">Tidak ada SKU aktif.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {mode === "import" && (
        <div className="space-y-4">
          <div className="bg-white border border-border rounded-md p-4">
            <p className="text-sm text-muted-foreground mb-3">Upload file Excel (.xlsx/.csv) dengan 2 kolom: <b>Nama SKU</b> dan <b>Qty</b>. Sistem mencocokkan nama dengan SKU aktif {targetLabel}.</p>
            <label data-testid="import-file-label" className="inline-flex items-center gap-2 h-10 px-4 rounded-md border border-dashed border-primary text-primary font-semibold cursor-pointer hover:bg-red-50 transition-colors">
              <UploadSimple size={18} weight="bold" /> Pilih File Excel
              <input data-testid="import-file" type="file" accept=".xlsx,.xls,.csv" onChange={onFile} className="hidden" />
            </label>
          </div>

          {parsed && (
            <div className="bg-white border border-border rounded-md p-4 space-y-3" data-testid="import-preview">
              <div className="flex items-center gap-2 text-sm font-semibold"><ListChecks size={18} className="text-green-600" /> {parsed.matched.length} SKU cocok & siap disimpan</div>
              {importMissing.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-md p-3" data-testid="import-missing">
                  <div className="text-sm font-semibold text-red-700 mb-1">{importMissing.length} produk aktif belum ada di file atau qty-nya kosong (wajib diisi, isi 0 jika kosong):</div>
                  <div className="text-xs text-red-600 max-h-32 overflow-y-auto">{importMissing.map((r) => <div key={r.product_id}>• {r.name}</div>)}</div>
                </div>
              )}
              {parsed.unmatched.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-md p-3" data-testid="import-unmatched">
                  <div className="text-sm font-semibold text-red-700 mb-1">{parsed.unmatched.length} nama SKU tidak cocok (dilewati):</div>
                  <div className="text-xs text-red-600 max-h-32 overflow-y-auto">{parsed.unmatched.map((n, i) => <div key={i}>• {n}</div>)}</div>
                </div>
              )}
              {parsed.matched.length > 0 && (
                <div className="max-h-48 overflow-y-auto border border-border rounded">
                  <table className="w-full text-sm"><tbody>
                    {parsed.matched.map((m) => (<tr key={m.product_id} className="border-t border-border first:border-t-0"><td className="px-3 py-1.5">{m.name}</td><td className="px-3 py-1.5 text-right font-semibold tabular-nums">{m.qty ?? <span className="text-red-600">kosong</span>}</td></tr>))}
                  </tbody></table>
                </div>
              )}
              <button data-testid="save-import-btn" onClick={saveImport} disabled={saving || parsed.matched.length === 0 || importMissing.length > 0 || !!listError} className="h-10 px-5 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60"><FloppyDisk size={18} weight="bold" /> {saving ? "Menyimpan..." : `Simpan ${parsed.matched.length} SKU`}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
