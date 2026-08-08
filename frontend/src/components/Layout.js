import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import {
  House, Package, Warehouse, Truck, ArrowsClockwise, ClipboardText,
  Storefront, SignOut, List, X,
} from "@phosphor-icons/react";

const NAV = [
  { to: "/", label: "Dashboard", icon: House, exact: true },
  { to: "/refills", label: "Refill / Serah Terima", icon: ArrowsClockwise },
  { to: "/closing", label: "Closing Harian", icon: ClipboardText, staffOnly: true },
  { to: "/branch-stock", label: "Stok Cabang", icon: Storefront },
  { to: "/warehouse", label: "Stok Gudang", icon: Warehouse, adminOnly: true },
  { to: "/inbound", label: "Barang Masuk", icon: Truck, adminOnly: true },
  { to: "/products", label: "Produk / SKU", icon: Package, adminOnly: true },
];

export default function Layout({ children }) {
  const { user, logout, isAdmin } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);

  const items = NAV.filter((n) => (!n.adminOnly || isAdmin) && (!n.staffOnly || !isAdmin));

  const doLogout = async () => { await logout(); nav("/login"); };

  return (
    <div className="min-h-screen flex bg-[hsl(210,40%,98%)]">
      {/* Sidebar */}
      <aside className={`fixed z-40 inset-y-0 left-0 w-64 bg-white border-r border-border flex flex-col transition-transform duration-200 lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="h-16 flex items-center gap-2 px-5 border-b border-border">
          <div className="h-8 w-8 rounded-md bg-primary flex items-center justify-center">
            <Warehouse size={18} weight="bold" className="text-white" />
          </div>
          <span className="font-head font-extrabold text-lg tracking-tight">StokFlow</span>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {items.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.exact}
              onClick={() => setOpen(false)}
              data-testid={`nav-${n.to.replace("/", "") || "dashboard"}`}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                  isActive ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`
              }
            >
              <n.icon size={20} weight="bold" />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="p-3 border-t border-border">
          <div className="px-2 py-2 mb-1">
            <div className="text-sm font-semibold truncate">{user?.name}</div>
            <div className="text-xs text-muted-foreground">{isAdmin ? "Admin Gudang" : user?.branch_name}</div>
          </div>
          <button onClick={doLogout} data-testid="logout-button" className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-600 transition-colors">
            <SignOut size={20} weight="bold" /> Keluar
          </button>
        </div>
      </aside>

      {open && <div className="fixed inset-0 bg-black/30 z-30 lg:hidden" onClick={() => setOpen(false)} />}

      {/* Main */}
      <div className="flex-1 lg:ml-64 min-w-0">
        <header className="h-16 bg-white border-b border-border flex items-center px-4 lg:px-8 sticky top-0 z-20">
          <button className="lg:hidden mr-3" onClick={() => setOpen(!open)} data-testid="menu-toggle">
            {open ? <X size={24} /> : <List size={24} />}
          </button>
          <div className="text-sm text-muted-foreground">
            {isAdmin ? "Monitoring seluruh cabang" : user?.branch_name}
          </div>
        </header>
        <main className="p-4 lg:p-8 max-w-[1400px]">{children}</main>
      </div>
    </div>
  );
}
