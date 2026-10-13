export const rp = (n) => "Rp" + Math.round(Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 0 });

export function PageHeader({ title, subtitle, action }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <h1 className="font-head text-2xl sm:text-3xl font-extrabold tracking-tight leading-none">{title}</h1>
        {subtitle && <p className="text-muted-foreground mt-2 text-sm">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function StatCard({ label, value, icon: Icon, tone = "default", onClick, testid }) {
  const tones = {
    default: "text-slate-700 bg-slate-100",
    blue: "text-primary bg-blue-50",
    green: "text-[hsl(142,71%,35%)] bg-green-50",
    amber: "text-[hsl(38,92%,40%)] bg-amber-50",
    red: "text-red-600 bg-red-50",
  };
  return (
    <div onClick={onClick} data-testid={testid} className={`bg-white border border-border rounded-md p-5 transition-all ${onClick ? "cursor-pointer hover:shadow-md hover:-translate-y-[2px] hover:border-primary/40" : "hover:shadow-sm hover:-translate-y-[1px]"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">{label}</span>
        {Icon && <span className={`h-9 w-9 rounded-md flex items-center justify-center shrink-0 ${tones[tone]}`}><Icon size={18} weight="bold" /></span>}
      </div>
      <div className="font-head text-base sm:text-2xl lg:text-3xl font-extrabold mt-3 tracking-tight leading-tight whitespace-nowrap">{value}</div>
    </div>
  );
}

const STATUS = {
  pending: { label: "Menunggu Gudang", cls: "bg-amber-100 text-amber-800" },
  prepared: { label: "Disiapkan", cls: "bg-indigo-100 text-indigo-800" },
  shipped: { label: "Serah Terima", cls: "bg-blue-100 text-blue-800" },
  disputed: { label: "Perlu Adjust", cls: "bg-orange-100 text-orange-800" },
  completed: { label: "Selesai", cls: "bg-green-100 text-green-800" },
  rejected: { label: "Ditolak", cls: "bg-red-100 text-red-700" },
  cancelled: { label: "Dibatalkan", cls: "bg-slate-200 text-slate-600" },
};

export function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, cls: "bg-slate-100 text-slate-700" };
  return <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${s.cls}`}>{s.label}</span>;
}

// Input uang dengan pemisah ribuan otomatis (tampil "100.000", simpan string digit "100000")
export function MoneyInput({ value, onChange, className, ...props }) {
  const digits = value === "" || value == null ? "" : String(value).replace(/\D/g, "");
  const display = digits === "" ? "" : Number(digits).toLocaleString("id-ID");
  return (
    <input
      {...props}
      type="text"
      inputMode="numeric"
      value={display}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      className={className}
    />
  );
}
