import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import {
  House, Package, Warehouse, Truck, ArrowsClockwise, ClipboardText,
  Storefront, SignOut, List, X, ChartLineUp, Wallet, UsersThree, Buildings,
  Bank, ShoppingCart, Receipt, Sun, ShoppingBag, MagnifyingGlass, Tag, FileText, TrendUp,
} from "@phosphor-icons/react";

const NAV = [
  { to: "/", label: "Dashboard", icon: House, exact: true, roles: ["owner", "warehouse_admin", "branch_staff"] },
  { to: "/refills", label: "Refill / Serah Terima", icon: ArrowsClockwise, roles: ["owner", "warehouse_admin", "branch_staff"] },
  { to: "/restock", label: "Restok Pagi", icon: Sun, roles: ["owner", "warehouse_admin", "branch_staff"] },
  { to: "/direct-sales", label: "Penjualan Langsung", icon: ShoppingBag, roles: ["owner"] },
  { to: "/opname", label: "Penyesuaian Stok", icon: ClipboardText, roles: ["owner", "warehouse_admin"] },
  { to: "/audit", label: "Laporan Audit Closing", icon: MagnifyingGlass, roles: ["owner"] },
  { to: "/closing", label: "Closing Harian", icon: ClipboardText, roles: ["branch_staff"] },
  { to: "/price-list", label: "Daftar Harga", icon: Tag, roles: ["owner", "warehouse_admin", "branch_staff"] },
  { to: "/branch-stock", label: "Stok Cabang", icon: Storefront, roles: ["owner", "branch_staff"] },
  { to: "/warehouse", label: "Stok Gudang", icon: Warehouse, roles: ["owner", "warehouse_admin"] },
  { to: "/inbound", label: "Barang Masuk", icon: Truck, roles: ["owner", "warehouse_admin"] },
  { to: "/supplier-po", label: "PO ke Supplier", icon: FileText, roles: ["owner"] },
  { to: "/products", label: "Produk / SKU", icon: Package, roles: ["owner", "warehouse_admin"] },
  { to: "/finance", label: "Saldo & Arus Kas", icon: Bank, roles: ["owner"] },
  { to: "/purchases", label: "Pembelian Supplier", icon: ShoppingCart, roles: ["owner"] },
  { to: "/finance-report", label: "Laporan Keuangan", icon: Receipt, roles: ["owner"] },
  { to: "/opex", label: "Biaya Operasional", icon: Wallet, roles: ["owner"] },
  { to: "/profit", label: "Laporan Profit", icon: ChartLineUp, roles: ["owner"] },
  { to: "/net-profit", label: "Laporan Nett Profit", icon: TrendUp, roles: ["owner"] },
  { to: "/users", label: "Manajemen User", icon: UsersThree, roles: ["owner"] },
  { to: "/branches", label: "Manajemen Cabang", icon: Buildings, roles: ["owner"] },
];

const ROLE_LABEL = { owner: "Owner", warehouse_admin: "Admin Gudang", branch_staff: "Staff Cabang" };

export default function Layout({ children }) {
  const { user, logout, role } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);

  const items = NAV.filter((n) => n.roles.includes(role));
  const doLogout = async () => { await logout(); nav("/login"); };

  return (
    <div className="min-h-screen flex bg-[hsl(210,40%,98%)]">
      <aside className={`fixed z-40 inset-y-0 left-0 w-64 bg-white border-r border-border flex flex-col transition-transform duration-200 lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="h-16 flex items-center gap-2 px-5 border-b border-border">
          <img src="/gjc-logo.png?v=2" alt="GJC" className="h-10 w-10 object-contain" />
          <span className="font-head font-extrabold text-lg tracking-tight">GJC Work Flow</span>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {items.map((n) => (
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
          ))}
        </nav>
        <div className="p-3 border-t border-border">
          <div className="px-2 py-2 mb-1">
            <div className="text-sm font-semibold truncate">{user?.name}</div>
            <div className="text-xs text-muted-foreground">{ROLE_LABEL[role]}{user?.branch_name ? ` • ${user.branch_name}` : ""}</div>
          </div>
          <button onClick={doLogout} data-testid="logout-button" className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-600 transition-colors">
            <SignOut size={20} weight="bold" /> Keluar
          </button>
        </div>
      </aside>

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
