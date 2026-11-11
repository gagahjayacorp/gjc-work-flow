import { useEffect, useState } from "react";
import api from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { ArrowsLeftRight, ArrowDown, ArrowUp } from "@phosphor-icons/react";

const CAT_CLS = {
  "Closing Cabang": "bg-emerald-100 text-emerald-800",
  "Closing Cabang (QRIS)": "bg-emerald-100 text-emerald-800",
  "Penjualan Langsung": "bg-green-100 text-green-800",
  "Pembayaran Piutang": "bg-green-100 text-green-800",
  "OPEX": "bg-red-100 text-red-700",
  "DP PO": "bg-amber-100 text-amber-800",
  "Pelunasan PO": "bg-amber-100 text-amber-800",
  "Pembelian Supplier": "bg-amber-100 text-amber-800",
  "Setor Tunai": "bg-blue-100 text-blue-800",
  "Uang Masuk Manual": "bg-green-100 text-green-800",
  "Uang Keluar Manual": "bg-red-100 text-red-700",
  "Penyesuaian Saldo": "bg-slate-200 text-slate-700",
};

export default function MutasiSaldo() {
  const [account, setAccount] = useState("all");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [data, setData] = useState({ moves: [], cash_opening: 0, bank_opening: 0, activated: false });

  const load = () => {
    const params = {};
    if (account !== "all") params.account = account;
    if (start) params.start = start;
    if (end) params.end = end;
    api.get("/finance/mutasi", { params }).then((r) => setData(r.data));
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [account, start, end]);

  const fmtTime = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const acctLabel = (a) => (a === "cash" ? "Cash" : "Rekening");

  return (
    <div>
      <PageHeader title="Mutasi Saldo" subtitle="Rincian seluruh pergerakan Saldo Cash & Rekening — urut dari terbaru. Saldo akun ditampilkan setelah tiap transaksi." />

      <div className="flex flex-wrap items-end gap-3 mb-4" data-testid="mutasi-filters">
        <div>
          <label className="text-xs font-semibold text-muted-foreground">Akun</label>
          <div className="mt-1 flex gap-1">
            {[["all", "Semua"], ["cash", "Cash"], ["bank", "Rekening"]].map(([v, l]) => (
              <button key={v} data-testid={`mutasi-acct-${v}`} onClick={() => setAccount(v)}
                className={`h-9 px-3 rounded-md border text-sm font-semibold transition-colors ${account === v ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>{l}</button>
            ))}
          </div>
        </div>
        <div><label className="text-xs font-semibold text-muted-foreground">Dari Tanggal</label><input data-testid="mutasi-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 block h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
        <div><label className="text-xs font-semibold text-muted-foreground">Sampai Tanggal</label><input data-testid="mutasi-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 block h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
        {(start || end) && <button data-testid="mutasi-clear" onClick={() => { setStart(""); setEnd(""); }} className="h-9 px-3 rounded-md border border-border text-sm font-medium hover:bg-slate-50 transition-colors">Reset Tanggal</button>}
      </div>

      <div className="bg-white border border-border rounded-md overflow-x-auto" data-testid="mutasi-table-wrap">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-3">Waktu</th>
              <th className="text-left px-4 py-3">Akun</th>
              <th className="text-left px-4 py-3">Jenis</th>
              <th className="text-left px-4 py-3">Keterangan</th>
              <th className="text-right px-4 py-3">Nominal</th>
              <th className="text-right px-4 py-3">Saldo Setelahnya</th>
            </tr>
          </thead>
          <tbody>
            {data.moves.map((m, i) => (
              <tr key={i} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`mutasi-row-${i}`}>
                <td className="px-4 py-3 whitespace-nowrap text-xs">{fmtTime(m.created_at)}<div className="text-[11px] text-muted-foreground">{m.date}</div></td>
                <td className="px-4 py-3"><span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${m.account === "cash" ? "bg-green-50 text-green-700" : "bg-blue-50 text-blue-700"}`}>{acctLabel(m.account)}</span></td>
                <td className="px-4 py-3"><span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${CAT_CLS[m.category] || "bg-slate-100 text-slate-700"}`}>{m.category}</span></td>
                <td className="px-4 py-3 text-muted-foreground">{m.description || "-"}</td>
                <td className={`px-4 py-3 text-right tabular-nums font-semibold whitespace-nowrap ${m.direction === "in" ? "text-green-700" : "text-red-600"}`}>
                  <span className="inline-flex items-center gap-1 justify-end">{m.direction === "in" ? <ArrowDown size={13} weight="bold" /> : <ArrowUp size={13} weight="bold" />}{m.direction === "in" ? "+" : "−"}{rp(m.amount)}</span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums font-bold whitespace-nowrap">{rp(m.balance_after)}</td>
              </tr>
            ))}
            {data.moves.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-14 text-center text-muted-foreground"><ArrowsLeftRight size={28} className="mx-auto mb-2 opacity-40" />{data.activated ? "Belum ada mutasi saldo pada filter ini." : "Pelacakan saldo belum aktif. Aktifkan di halaman Saldo & Arus Kas."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
