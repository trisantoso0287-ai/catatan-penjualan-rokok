import React, { useEffect, useState, useMemo } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { db } from "../firebase";
import { collection, onSnapshot } from "firebase/firestore";
import {
  Package,
  AlertCircle,
  Banknote,
  ArrowRight,
  Gift,
} from "lucide-react";

// Pencocokan gambar otomatis berdasarkan nama/kode produk (termasuk override image_url)
const getProductImage = (product) => {
  if (!product) return null;
  if (typeof product === "object" && product.image_url && product.image_url.trim()) {
    return product.image_url.trim();
  }

  const nama = typeof product === "string" ? product : product.nama || "";
  const kode = typeof product === "object" ? product.kode || "" : "";
  const lower = `${nama} ${kode}`.toLowerCase();

  // Gambar Rokok
  if (lower.includes("altus")) return "/images/altus-white.jpg";
  if (lower.includes("fortan")) return "/images/fortan-gold.jpg";
  if (lower.includes("tani") || lower.includes("madjoe")) return "/images/tani-madjoe.jpg";

  // Gambar Spuit & Konektor
  if (lower.includes("spuit") || lower.includes("spoit")) return "/images/spuit.jpg";
  if (lower.includes("konektor") && lower.includes("kayu")) return "/images/konektor-kayu.jpg";
  if (lower.includes("konektor") && lower.includes("tanduk")) return "/images/konektor-tanduk.png";

  return null;
};

const getTimestampMs = (ts) => {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (ts.seconds) return ts.seconds * 1000;
  return 0;
};

export default function Dashboard() {
  const navigate = useNavigate();
  const { isAdmin } = useOutletContext();

  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [logs, setLogs] = useState([]);
  const [deposits, setDeposits] = useState([]);

  useEffect(() => {
    const u1 = onSnapshot(collection(db, "products"), (s) =>
      setProducts(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "sales"), (s) =>
      setSales(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(collection(db, "stock_logs"), (s) =>
      setLogs(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u4 = onSnapshot(collection(db, "deposits"), (s) =>
      setDeposits(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  // 1. Hitung Wajib Disetor (Mengikuti logika "Siap Disetor (Terjual Lunas Terbaru)" di Setoran.jsx)
  const totalWajibSetor = useMemo(() => {
    const hasLegacyGlobalDeposit = deposits.some(
      (d) => !Array.isArray(d.items) || d.items.length === 0
    );

    let cutoffDate = "";
    let cutoffCreatedMs = 0;
    if (hasLegacyGlobalDeposit && deposits.length > 0) {
      const sortedDeps = [...deposits].sort((a, b) => {
        const cmp = (b.tanggal || "").localeCompare(a.tanggal || "");
        if (cmp !== 0) return cmp;
        return getTimestampMs(b.created_at) - getTimestampMs(a.created_at);
      });
      cutoffDate = sortedDeps[0].tanggal || "";
      cutoffCreatedMs = getTimestampMs(sortedDeps[0].created_at);
    }

    const soldMap = {};
    sales.forEach((s) => {
      if (s.is_gratis || s.status !== "Lunas") return;

      if (hasLegacyGlobalDeposit && cutoffDate) {
        if ((s.tanggal_jual || "") < cutoffDate) return;
        if ((s.tanggal_jual || "") === cutoffDate && cutoffCreatedMs > 0) {
          const saleMs = getTimestampMs(s.created_at);
          if (saleMs > 0 && saleMs <= cutoffCreatedMs) return;
        }
      }

      (s.items || []).forEach((it) => {
        const pid = it.product_id || it.kode;
        if (!pid) return;
        const prodMaster = products.find((p) => p.id === it.product_id);
        const hargaAsli =
          Number(it.harga_asli_locked) ||
          Number(prodMaster?.harga_asli) ||
          0;
        if (hargaAsli <= 0) return;

        if (!soldMap[pid]) {
          soldMap[pid] = { harga_asli: hargaAsli, sold_qty: 0 };
        }
        soldMap[pid].sold_qty += Number(it.qty) || 0;
      });
    });

    const depositedQtyMap = {};
    if (!hasLegacyGlobalDeposit) {
      deposits.forEach((d) => {
        (d.items || []).forEach((it) => {
          const pid = it.product_id || it.kode;
          if (!pid) return;
          depositedQtyMap[pid] =
            (depositedQtyMap[pid] || 0) + (Number(it.qty) || 0);
        });
      });
    }

    return Object.entries(soldMap).reduce((sum, [pid, info]) => {
      const alreadyDeposited = depositedQtyMap[pid] || 0;
      const remainingQty = Math.max(0, info.sold_qty - alreadyDeposited);
      return sum + remainingQty * info.harga_asli;
    }, 0);
  }, [sales, deposits, products]);

  const totalPiutang = sales
    .filter((s) => !s.is_gratis && s.status !== "Lunas")
    .reduce((sum, s) => sum + (Number(s.sisa_utang) || 0), 0);

  // 2. Hitung Keluar/Terjual & Total Masuk per Produk
  const productStats = useMemo(() => {
    const soldMap = {};
    sales.forEach((s) => {
      (s.items || []).forEach((it) => {
        soldMap[it.product_id] = (soldMap[it.product_id] || 0) + (Number(it.qty) || 0);
      });
    });

    const inMap = {};
    logs
      .filter((l) => l.tipe === "masuk")
      .forEach((l) => {
        inMap[l.product_id] = (inMap[l.product_id] || 0) + (Number(l.qty) || 0);
      });

    return [...products]
      .filter((p) => (Number(p.stok_saat_ini) || 0) > 0)
      .sort((a, b) => (a.kode || "").localeCompare(b.kode || ""))
      .map((p) => {
        const terjual = soldMap[p.id] || 0;
        const totalMasuk = inMap[p.id] || terjual + (Number(p.stok_saat_ini) || 0);
        return { ...p, terjual, totalMasuk };
      });
  }, [products, sales, logs]);

  return (
    <div className="space-y-6 pb-20">
      <div>
        <h1 className="text-xl font-bold text-slate-800">Dashboard D'Magnus</h1>
        <p className="text-sm text-slate-500">
          Karangdaleman • {isAdmin ? "Ringkasan Stok, Setoran & Piutang" : "Ringkasan Stok & Piutang"}
        </p>
      </div>

      {/* Kartu Keuangan Utama */}
      <div className={`grid grid-cols-1 ${isAdmin ? "sm:grid-cols-2" : ""} gap-4`}>
        {/* Wajib Bayar ke Toko (Harga Asli) - Hanya tampil saat Admin Login */}
        {isAdmin && (
          <div
            onClick={() => navigate("/setoran")}
            className="bg-amber-50 border border-amber-200 p-4 rounded-xl cursor-pointer hover:shadow-md transition"
          >
            <div className="flex items-center justify-between text-amber-800 text-xs font-medium mb-1">
              <span>Wajib Disetor</span>
              <Banknote size={16} />
            </div>
            <p className="text-xl font-bold text-amber-950">
              Rp {totalWajibSetor.toLocaleString("id-ID")}
            </p>
          </div>
        )}

        {/* Besaran Piutang (Klik menuju halaman Piutang) */}
        <div
          onClick={() => navigate("/piutang")}
          className="bg-rose-50 border border-rose-200 p-4 rounded-xl cursor-pointer hover:shadow-md transition group"
        >
          <div className="flex items-center justify-between text-rose-700 text-xs font-medium mb-1">
            <span>Total Piutang Berjalan</span>
            <AlertCircle size={16} />
          </div>
          <p className="text-xl font-bold text-rose-900">
            Rp {totalPiutang.toLocaleString("id-ID")}
          </p>
          <p className="text-[11px] text-rose-600 mt-1 flex items-center gap-1 group-hover:underline">
            Lihat daftar utang <ArrowRight size={12} />
          </p>
        </div>
      </div>

      {/* Grid Produk dengan Ikon/Foto */}
      <div>
        <h2 className="font-semibold text-slate-800 text-sm mb-3">
          Pantauan Stok per Produk (Keluar / Distok)
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {productStats.map((p) => {
            const imgSrc = getProductImage(p);
            const isGratis = Boolean(p.is_gratis || (Number(p.harga_asli) || 0) === 0);

            return (
              <div
                key={p.id}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col"
              >
                <div className="h-28 bg-slate-100 flex items-center justify-center overflow-hidden relative">
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt={p.nama}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package size={36} className="text-slate-400" />
                  )}
                  {isGratis && (
                    <span className="absolute top-2 right-2 text-[10px] px-2 py-0.5 rounded-full bg-purple-600/90 text-white font-medium inline-flex items-center gap-1 shadow-sm">
                      <Gift size={10} /> Gratis
                    </span>
                  )}
                </div>
                <div className="p-3 flex-1 flex flex-col justify-between space-y-2">
                  <div>
                    <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                      {p.kode}
                    </span>
                    <h3 className="font-bold text-slate-800 text-sm mt-1 leading-tight">
                      {p.nama}
                    </h3>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Keluar / Stok</span>
                      <span className="font-semibold text-slate-700">
                        {p.terjual} / {p.totalMasuk}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs items-center">
                      <span className="text-slate-500">Sisa Stok</span>
                      <span
                        className={`font-bold px-2 py-0.5 rounded-full ${
                          p.stok_saat_ini <= 5
                            ? "bg-rose-100 text-rose-700"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {p.stok_saat_ini} {p.satuan}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}