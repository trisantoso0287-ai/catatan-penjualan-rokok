import React, { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";

import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Stok from "./pages/Stok";
import Penjualan from "./pages/Penjualan";
import Piutang from "./pages/Piutang";
import Setoran from "./pages/Setoran";
import Laporan from "./pages/Laporan";
import Arsip from "./pages/Arsip";
import DistributorView from "./pages/DistributorView";

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setChecking(false);
    });
    return () => unsub();
  }, []);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Memuat D'Magnus...
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={user ? <Navigate to="/" replace /> : <Login />}
        />
        <Route path="/distributor" element={<DistributorView />} />

        {/* Rute Utama: Bisa diakses umum (Read-Only), fitur edit aktif jika user login */}
        <Route path="/" element={<Layout user={user} />}>
          <Route index element={<Dashboard />} />
          <Route path="stok" element={<Stok />} />
          <Route path="penjualan" element={<Penjualan />} />
          <Route path="piutang" element={<Piutang />} />
          <Route path="setoran" element={<Setoran />} />
          <Route path="laporan" element={<Laporan />} />
          <Route
            path="arsip"
            element={user ? <Arsip /> : <Navigate to="/" replace />}
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}