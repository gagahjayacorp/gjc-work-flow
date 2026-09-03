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
import Inbound from "@/pages/Inbound";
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
import NetProfitReport from "@/pages/NetProfitReport";
import OpexPage from "@/pages/OpexPage";
import UsersPage from "@/pages/UsersPage";
import BranchesPage from "@/pages/BranchesPage";
import FinancePage from "@/pages/FinancePage";
import PurchasesPage from "@/pages/PurchasesPage";
import FinanceReport from "@/pages/FinanceReport";
import PriceList from "@/pages/PriceList";
import SupplierPO from "@/pages/SupplierPO";
import SetInitialStock from "@/pages/SetInitialStock";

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
          <Route path="/closing" element={page(<Closing />, ["branch_staff"])} />
          <Route path="/price-list" element={page(<PriceList />, ["owner", "warehouse_admin", "branch_staff"])} />
          <Route path="/supplier-po" element={page(<SupplierPO />, ["owner"])} />
          <Route path="/set-initial-stock" element={page(<SetInitialStock />, ["owner"])} />
          <Route path="/branch-stock" element={page(<BranchStock />, ["owner", "branch_staff"])} />
          <Route path="/warehouse" element={page(<WarehouseStock />, WH)} />
          <Route path="/inbound" element={page(<Inbound />, WH)} />
          <Route path="/products" element={page(<Products />, WH)} />
          <Route path="/opex" element={page(<OpexPage />, ["owner"])} />
          <Route path="/profit" element={page(<ProfitReport />, ["owner"])} />
          <Route path="/net-profit" element={page(<NetProfitReport />, ["owner"])} />
          <Route path="/direct-sales" element={page(<DirectSalePage />, ["owner"])} />
          <Route path="/opname" element={page(<StockOpname />, ["owner", "warehouse_admin"])} />
          <Route path="/audit" element={page(<AuditReport />, ["owner"])} />
          <Route path="/finance" element={page(<FinancePage />, ["owner"])} />
          <Route path="/purchases" element={page(<PurchasesPage />, ["owner"])} />
          <Route path="/finance-report" element={page(<FinanceReport />, ["owner"])} />
          <Route path="/users" element={page(<UsersPage />, ["owner"])} />
          <Route path="/branches" element={page(<BranchesPage />, ["owner"])} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
