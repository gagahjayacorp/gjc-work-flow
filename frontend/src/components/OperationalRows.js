import { Plus, Trash } from "@phosphor-icons/react";

export function OperationalRows({ items, onChange }) {
  const update = (i, field, val) => onChange(items.map((r, idx) => (idx === i ? { ...r, [field]: val } : r)));
  const add = () => onChange([...items, { amount: "", note: "" }]);
  const remove = (i) => onChange(items.length <= 1 ? items : items.filter((_, idx) => idx !== i));
  return (
    <div className="space-y-2" data-testid="operational-rows">
      {items.map((r, i) => (
        <div key={i} className="flex gap-2 items-center" data-testid={`op-row-${i}`}>
          <input data-testid={`op-amount-${i}`} type="number" min="0" inputMode="numeric" value={r.amount} onChange={(e) => update(i, "amount", e.target.value)} placeholder="Nominal Rp" className="w-32 shrink-0 h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <input data-testid={`op-note-${i}`} value={r.note} onChange={(e) => update(i, "note", e.target.value)} placeholder="Keterangan" className="flex-1 min-w-0 h-9 px-2 rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <button type="button" data-testid={`op-remove-${i}`} onClick={() => remove(i)} disabled={items.length <= 1} className="h-9 w-9 shrink-0 flex items-center justify-center rounded border border-border text-red-500 disabled:opacity-30 hover:bg-red-50 transition-colors"><Trash size={16} /></button>
        </div>
      ))}
      <button type="button" data-testid="op-add-btn" onClick={add} className="h-9 px-3 rounded-md border border-dashed border-primary text-primary text-sm font-semibold flex items-center gap-1 hover:bg-red-50 transition-colors"><Plus size={16} weight="bold" /> Tambah Operasional</button>
    </div>
  );
}
