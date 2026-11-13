import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import api, { apiErr } from "@/lib/api";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  House, Package, Warehouse, Truck, ArrowsClockwise, ClipboardText, Stack,
  Storefront, SignOut, List, X, ChartLineUp, ChartBar, Wallet, UsersThree, Buildings,
  Bank, ShoppingCart, Receipt, Sun, ShoppingBag, MagnifyingGlass, Tag, FileText, TrendUp, Lock, ArrowsLeftRight, ArrowUUpLeft,
} from "@phosphor-icons/react";

const ALL = ["owner", "warehouse_admin", "branch_staff"];
const GROUPS = [
  { label: "Operasional Harian", items: [
    { to: "/", label: "Dashboard", icon: House, exact: true, roles: ALL },
    { to: "/restock", label: "Restok", icon: Sun, roles: ALL },
    { to: "/refills", label: "Refill", icon: ArrowsClockwise, roles: ALL },
    { to: "/transfers", label: "Transfer ke Gudang", icon: ArrowUUpLeft, roles: ALL },
    { to: "/direct-sales", label: "Penjualan Langsung", icon: ShoppingBag, roles: ["owner"] },
    { to: "/closing", label: "Closing Harian", icon: ClipboardText, roles: ["branch_staff"] },
  ] },
  { label: "Stok & Produk", items: [
    { to: "/warehouse", label: "Stok Gudang", icon: Warehouse, roles: ["owner", "warehouse_admin"] },
    { to: "/branch-stock", label: "Stok Cabang", icon: Storefront, roles: ["owner", "branch_staff"] },
    { to: "/products", label: "Produk / SKU", icon: Package, roles: ["owner", "warehouse_admin"] },
    { to: "/price-list", label: "Daftar Harga", icon: Tag, roles: ALL },
    { to: "/purchase-orders", label: "PO & Barang Masuk", icon: FileText, roles: ["owner", "warehouse_admin"] },
    { to: "/opname", label: "Penyesuaian Stok", icon: ClipboardText, roles: ["owner", "warehouse_admin"] },
    { to: "/set-initial-stock", label: "Set Stok Awal", icon: Stack, roles: ["owner"] },
  ] },
  { label: "Keuangan", items: [
    { to: "/finance", label: "Saldo & Arus Kas", icon: Bank, roles: ["owner"] },
    { to: "/mutasi", label: "Mutasi Saldo", icon: ArrowsLeftRight, roles: ["owner"] },
    { to: "/opex", label: "Biaya Operasional", icon: Wallet, roles: ["owner"] },
    { to: "/audit", label: "Laporan Closing", icon: MagnifyingGlass, roles: ["owner"] },
    { to: "/finance-report", label: "Laporan Keuangan", icon: Receipt, roles: ["owner"] },
    { to: "/profit", label: "Laporan Profit", icon: ChartLineUp, roles: ["owner"] },
    { to: "/product-analysis", label: "Analisa Produk", icon: ChartBar, roles: ["owner"] },
  ] },
  { label: "Manajemen", items: [
    { to: "/users", label: "Manajemen User", icon: UsersThree, roles: ["owner"] },
    { to: "/branches", label: "Manajemen Cabang", icon: Buildings, roles: ["owner"] },
  ] },
];

const ROLE_LABEL = { owner: "Owner", warehouse_admin: "Admin Gudang", branch_staff: "Staff Cabang" };

export default function Layout({ children }) {
  const { user, logout, role } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });

  const isOwner = role === "owner";
  const groups = GROUPS
    .map((g) => ({ ...g, items: g.items.filter((n) => n.roles.includes(role)) }))
    .filter((g) => g.items.length);
  let flat = groups.flatMap((g) => g.items);
  if (!isOwner) {
    const dash = flat.find((i) => i.to === "/");
    const price = flat.find((i) => i.to === "/price-list");
    const rest = flat.filter((i) => i.to !== "/" && i.to !== "/price-list");
    flat = [dash, price, ...rest].filter(Boolean);
  }
  const doLogout = async () => { await logout(); nav("/login"); };
  const savePassword = async () => {
    if (!pw.current || !pw.next) return toast.error("Isi password saat ini & password baru");
    if (pw.next.length < 4) return toast.error("Password baru minimal 4 karakter");
    if (pw.next !== pw.confirm) return toast.error("Konfirmasi password tidak cocok");
    try {
      await api.post("/auth/change-password", { current_password: pw.current, new_password: pw.next });
      toast.success("Password berhasil diubah");
      setPwOpen(false); setPw({ current: "", next: "", confirm: "" });
    } catch (e) { toast.error(apiErr(e)); }
  };

  const renderLink = (n) => (
    <NavLink key={n.to} to={n.to} end={n.exact} onClick={() => setOpen(false)}
      data-testid={`nav-${n.to.replace("/", "") || "dashboard"}`}
      className={({ isActive }) =>
        `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
          isActive ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        }`
      }>
      <n.icon size={20} weight="bold" />
      {n.label}
    </NavLink>
  );

  return (
    <div className="min-h-screen flex bg-[hsl(210,40%,98%)]">
      <aside className={`fixed z-40 inset-y-0 left-0 w-64 bg-white border-r border-border flex flex-col transition-transform duration-200 lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="h-16 flex items-center gap-2 px-5 border-b border-border">
          <img src="/gjc-logo.png?v=8" alt="GJC" className="h-14 w-14 object-contain" />
          <span className="font-head font-extrabold text-lg tracking-tight">GJC Work Flow</span>
        </div>
        <nav className="flex-1 p-3 overflow-y-auto">
          {isOwner ? (
            groups.map((g, gi) => (
              <div key={g.label} className={gi > 0 ? "mt-2 pt-2 border-t border-border" : ""}>
                <div className="px-3 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{g.label}</div>
                <div className="space-y-1">{g.items.map(renderLink)}</div>
              </div>
            ))
          ) : (
            <div className="space-y-1">{flat.map(renderLink)}</div>
          )}
        </nav>
        <div className="p-3 border-t border-border">
          <div className="px-2 py-2 mb-1">
            <div className="text-sm font-semibold truncate">{user?.name}</div>
            <div className="text-xs text-muted-foreground">{ROLE_LABEL[role]}{user?.branch_name ? ` • ${user.branch_name}` : ""}</div>
          </div>
          <button onClick={() => setPwOpen(true)} data-testid="change-password-button" className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors">
            <Lock size={20} weight="bold" /> Ubah Password
          </button>
          <button onClick={doLogout} data-testid="logout-button" className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-600 transition-colors">
            <SignOut size={20} weight="bold" /> Keluar
          </button>
        </div>
      </aside>

      <Dialog open={pwOpen} onOpenChange={setPwOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ubah Password</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><label className="text-sm font-medium">Password Saat Ini</label><input data-testid="cp-current" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Password Baru</label><input data-testid="cp-new" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} placeholder="minimal 4 karakter" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
            <div><label className="text-sm font-medium">Konfirmasi Password Baru</label><input data-testid="cp-confirm" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>
          <DialogFooter><button data-testid="cp-save" onClick={savePassword} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Simpan Password</button></DialogFooter>
        </DialogContent>
      </Dialog>

      {open && <div className="fixed inset-0 bg-black/30 z-30 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex-1 lg:ml-64 min-w-0">
        <header className="h-16 bg-white border-b border-border flex items-center px-4 lg:px-8 sticky top-0 z-20">
          <button className="lg:hidden mr-3" onClick={() => setOpen(!open)} data-testid="menu-toggle">
            {open ? <X size={24} /> : <List size={24} />}
          </button>
          <div className="text-sm text-muted-foreground">
            {role === "branch_staff" ? user?.branch_name : "Monitoring seluruh cabang & gudang"}
          </div>
        </header>
        <main className="p-4 lg:p-8 max-w-[1400px]">{children}</main>
      </div>
    </div>
  );
}
