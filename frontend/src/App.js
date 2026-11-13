import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/context/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import Layout from "@/components/Layout";
import { Toaster } from "sonner";

import Login from "@/pages/Login";
import Dashboard from "@/pages/Dashboard";
import Products from "@/pages/Products";
import WarehouseStock from "@/pages/WarehouseStock";
import PurchaseOrders from "@/pages/PurchaseOrders";
import BranchStock from "@/pages/BranchStock";
import Refills from "@/pages/Refills";
import RefillDetail from "@/pages/RefillDetail";
import RestokPage from "@/pages/RestokPage";
import RestokDetail from "@/pages/RestokDetail";
import DirectSalePage from "@/pages/DirectSalePage";
import AuditReport from "@/pages/AuditReport";
import StockOpname from "@/pages/StockOpname";
import Closing from "@/pages/Closing";
import ProfitReport from "@/pages/ProfitReport";
import ProductAnalysis from "@/pages/ProductAnalysis";
import OpexPage from "@/pages/OpexPage";
import UsersPage from "@/pages/UsersPage";
import BranchesPage from "@/pages/BranchesPage";
import FinancePage from "@/pages/FinancePage";
import MutasiSaldo from "@/pages/MutasiSaldo";
import FinanceReport from "@/pages/FinanceReport";
import PriceList from "@/pages/PriceList";
import SetInitialStock from "@/pages/SetInitialStock";
import TransferPage from "@/pages/TransferPage";

const WH = ["owner", "warehouse_admin"];
const ALL = ["owner", "warehouse_admin", "branch_staff"];

const page = (el, allow) => (
  <ProtectedRoute allow={allow}>
    <Layout>{el}</Layout>
  </ProtectedRoute>
);

function App() {
  return (
    <AuthProvider>
      <Toaster position="top-right" richColors />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={page(<Dashboard />, ALL)} />
          <Route path="/refills" element={page(<Refills />, ALL)} />
          <Route path="/refills/:id" element={page(<RefillDetail />, ALL)} />
          <Route path="/restock" element={page(<RestokPage />, ALL)} />
          <Route path="/restock/:id" element={page(<RestokDetail />, ALL)} />
          <Route path="/transfers" element={page(<TransferPage />, ALL)} />
          <Route path="/closing" element={page(<Closing />, ["branch_staff"])} />
          <Route path="/price-list" element={page(<PriceList />, ["owner", "warehouse_admin", "branch_staff"])} />
          <Route path="/set-initial-stock" element={page(<SetInitialStock />, ["owner"])} />
          <Route path="/branch-stock" element={page(<BranchStock />, ["owner", "branch_staff"])} />
          <Route path="/warehouse" element={page(<WarehouseStock />, WH)} />
          <Route path="/purchase-orders" element={page(<PurchaseOrders />, WH)} />
          <Route path="/products" element={page(<Products />, WH)} />
          <Route path="/opex" element={page(<OpexPage />, ["owner"])} />
          <Route path="/profit" element={page(<ProfitReport />, ["owner"])} />
          <Route path="/product-analysis" element={page(<ProductAnalysis />, ["owner"])} />
          <Route path="/direct-sales" element={page(<DirectSalePage />, ["owner"])} />
          <Route path="/opname" element={page(<StockOpname />, ["owner", "warehouse_admin"])} />
          <Route path="/audit" element={page(<AuditReport />, ["owner"])} />
          <Route path="/finance" element={page(<FinancePage />, ["owner"])} />
          <Route path="/mutasi" element={page(<MutasiSaldo />, ["owner"])} />
          <Route path="/finance-report" element={page(<FinanceReport />, ["owner"])} />
          <Route path="/users" element={page(<UsersPage />, ["owner"])} />
          <Route path="/branches" element={page(<BranchesPage />, ["owner"])} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
