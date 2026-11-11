import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { rp, MoneyInput } from "@/components/ui-kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export function DirectSalePaymentDialog({ sale, onClose, onSaved }) {
  const remaining = sale ? Math.max(0, (sale.total || 0) - (sale.paid_amount || 0)) : 0;
  const [amount, setAmount] = useState(0);
  const [account, setAccount] = useState("cash");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!sale) return;
    setAmount(Math.round(remaining)); setAccount("cash"); setNote("");
    setDate(new Date().toISOString().slice(0, 10));
  }, [sale]);

  if (!sale) return null;
  const submit = async () => {
    if (!(Number(amount) > 0)) return toast.error("Nominal pembayaran harus lebih dari 0");
    if (Number(amount) > remaining) return toast.error("Nominal melebihi sisa piutang");
    setSaving(true);
    try {
      await api.post(`/direct-sales/${sale.id}/payments`, { amount: Number(amount), account, date, note });
      toast.success(account === "transfer" ? "Pembayaran dicatat, masuk ke saldo Rekening" : "Pembayaran dicatat, masuk ke saldo Cash");
      onSaved();
    } catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  return (
    <Dialog open={!!sale} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md w-[95vw]" data-testid="ds-payment-dialog">
        <DialogHeader><DialogTitle>Input Pembayaran Piutang</DialogTitle></DialogHeader>
        <div className="text-sm bg-slate-50 rounded-md p-3 space-y-1">
          <div>Pembeli: <b>{sale.buyer_name}</b></div>
          <div>Total {rp(sale.total)} • Terbayar {rp(sale.paid_amount || 0)}</div>
          <div>Sisa piutang: <b className="text-amber-700" data-testid="ds-payment-remaining">{rp(remaining)}</b></div>
        </div>
        <div><label className="text-sm font-medium">Nominal (Rp)</label><MoneyInput data-testid="ds-payment-amount" value={amount} onChange={setAmount} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
        <div className="flex gap-2">
          {[["cash", "Cash"], ["transfer", "Transfer"]].map(([v, l]) => (
            <button key={v} type="button" data-testid={`ds-payment-account-${v}`} onClick={() => setAccount(v)} className={`flex-1 h-10 rounded-md border font-semibold text-sm transition-colors ${account === v ? "bg-primary text-white border-primary" : "border-border hover:bg-slate-50"}`}>{l}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input data-testid="ds-payment-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <input data-testid="ds-payment-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (opsional)" className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        </div>
        <DialogFooter><button data-testid="ds-payment-submit" onClick={submit} disabled={saving} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Menyimpan..." : "Simpan Pembayaran"}</button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
