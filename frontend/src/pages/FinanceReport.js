import { useEffect, useState } from "react";
import api from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { ArrowDown, ArrowUp, Scales, Receipt } from "@phosphor-icons/react";

export default function FinanceReport() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [data, setData] = useState(null);

  useEffect(() => { api.get("/finance/ledger", { params: { month } }).then((r) => setData(r.data)); }, [month]);

  const breakdown = (type) => {
    if (!data) return [];
    const m = {};
    data.entries.filter((e) => e.type === type).forEach((e) => { m[e.category] = (m[e.category] || 0) + e.amount; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  };

  return (
    <div>
      <PageHeader title="Laporan Keuangan" subtitle="Rekap uang masuk vs keluar, termasuk detail pembayaran ke supplier." action={
        <input data-testid="finreport-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
      } />

      {!data ? <div className="text-muted-foreground">Memuat…</div> : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Uang Masuk</span><span className="h-9 w-9 rounded-md bg-green-50 text-green-700 flex items-center justify-center"><ArrowDown size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3 text-green-700" data-testid="report-total-in">{rp(data.total_in)}</div></div>
            <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Uang Keluar</span><span className="h-9 w-9 rounded-md bg-red-50 text-red-600 flex items-center justify-center"><ArrowUp size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3 text-red-600" data-testid="report-total-out">{rp(data.total_out)}</div></div>
            <div className={`rounded-md p-5 ${data.net >= 0 ? "bg-primary text-white" : "bg-red-600 text-white"}`}><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-white/70 font-semibold">Selisih Bersih</span><span className="h-9 w-9 rounded-md bg-white/20 flex items-center justify-center"><Scales size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3" data-testid="report-net">{rp(data.net)}</div></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
            <div className="bg-white border border-border rounded-md p-5">
              <h3 className="font-head font-bold text-green-700 mb-3">Rincian Uang Masuk</h3>
              {breakdown("in").length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada.</p> :
                breakdown("in").map(([cat, amt]) => <div key={cat} className="flex justify-between py-1.5 border-b border-border last:border-0 text-sm"><span>{cat}</span><b className="tabular-nums text-green-700">{rp(amt)}</b></div>)}
            </div>
            <div className="bg-white border border-border rounded-md p-5">
              <h3 className="font-head font-bold text-red-600 mb-3">Rincian Uang Keluar</h3>
              {breakdown("out").length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada.</p> :
                breakdown("out").map(([cat, amt]) => <div key={cat} className="flex justify-between py-1.5 border-b border-border last:border-0 text-sm"><span>{cat}</span><b className="tabular-nums text-red-600">{rp(amt)}</b></div>)}
            </div>
          </div>

          <h2 className="font-head text-lg font-bold mb-3">Buku Kas (Semua Transaksi)</h2>
          <div className="bg-white border border-border rounded-md overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
                <tr><th className="text-left px-4 py-3">Tanggal</th><th className="text-left px-4 py-3">Kategori</th><th className="text-left px-4 py-3">Keterangan</th><th className="text-right px-4 py-3">Masuk</th><th className="text-right px-4 py-3">Keluar</th></tr>
              </thead>
              <tbody>
                {data.entries.map((e, i) => (
                  <tr key={i} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`ledger-row-${i}`}>
                    <td className="px-4 py-3 tabular-nums">{e.date}</td>
                    <td className="px-4 py-3">{e.category}</td>
                    <td className="px-4 py-3 text-muted-foreground">{e.description || "-"}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-green-700">{e.type === "in" ? rp(e.amount) : "-"}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-red-600">{e.type === "out" ? rp(e.amount) : "-"}</td>
                  </tr>
                ))}
                {data.entries.length === 0 && <tr><td colSpan={5} className="px-4 py-12 text-center text-muted-foreground"><Receipt size={28} className="mx-auto mb-2 opacity-40" />Belum ada transaksi bulan ini.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
