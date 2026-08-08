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
import Closing from "@/pages/Closing";

const page = (el, adminOnly) => (
  <ProtectedRoute adminOnly={adminOnly}>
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
          <Route path="/" element={page(<Dashboard />)} />
          <Route path="/refills" element={page(<Refills />)} />
          <Route path="/refills/:id" element={page(<RefillDetail />)} />
          <Route path="/closing" element={page(<Closing />)} />
          <Route path="/branch-stock" element={page(<BranchStock />)} />
          <Route path="/warehouse" element={page(<WarehouseStock />, true)} />
          <Route path="/inbound" element={page(<Inbound />, true)} />
          <Route path="/products" element={page(<Products />, true)} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
