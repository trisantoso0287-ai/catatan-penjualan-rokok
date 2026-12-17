import React, { useEffect, useState } from "react";
import { db } from "../firebase";
import { collection, onSnapshot, query, orderBy } from "firebase/firestore";
import { Eye } from "lucide-react";

export default function DistributorView() {
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [deposits, setDeposits] = useState([]);

  useEffect(() => {
    const u1 = onSnapshot(collection(db, "products"), (s) =>
      setProducts(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "sales"), (s) =>
      setSales(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(
      query(collection(db, "deposits"), orderBy("tanggal", "desc")),
      (s) => setDeposits(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const totalWajibSetor = sales
    .filter((s) => !s.is_gratis && s.status === "Lunas")
    .reduce((sum, s) => sum + (Number(s.total_harga_asli) || 0), 0);
  const totalSudahDisetor = deposits.reduce((sum, d) => sum + (d.nominal || 0), 0);
  const sisaSetor = Math.max(0, totalWajibSetor - totalSudahDisetor);

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="bg-slate-900 text-white p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold">D'Magnus — Karangdaleman</h1>
            <p className="text-xs text-emerald-400">Laporan Konsinyasi Real-Time (Mode Distributor)</p>
          </div>
          <span className="text-xs bg-slate-800 px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 w-fit">
            <Eye size={14} /> Hanya Lihat (Read-Only)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-4 rounded-xl border">
            <p className="text-xs text-slate-500">Total Wajib Setor (Lunas)</p>
            <p className="text-lg font-bold text-slate-800">Rp {totalWajibSetor.toLocaleString("id-ID")}</p>
          </div>
          <div className="bg-white p-4 rounded-xl border">
            <p className="text-xs text-slate-500">Sudah Disetor</p>
            <p className="text-lg font-bold text-emerald-700">Rp {totalSudahDisetor.toLocaleString("id-ID")}</p>
          </div>
          <div className="bg-amber-50 p-4 rounded-xl border border-amber-200">
            <p className="text-xs text-amber-800">Sisa Kewajiban Setor</p>
            <p className="text-lg font-bold text-amber-950">Rp {sisaSetor.toLocaleString("id-ID")}</p>
          </div>
        </div>

        {/* Tabel Sisa Stok */}
        <div className="bg-white rounded-xl border overflow-x-auto">
          <div className="p-3 bg-slate-50 border-b font-semibold text-sm text-slate-700">
            Pantauan Sisa Stok Saat Ini
          </div>
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-600 border-b">
              <tr>
                <th className="p-3">Kode</th>
                <th className="p-3">Nama Barang</th>
                <th className="p-3 text-right">Harga Asli</th>
                <th className="p-3 text-center">Sisa Stok</th>
                <th className="p-3 text-right">Nilai Sisa</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-mono font-semibold">{p.kode}</td>
                  <td className="p-3 font-medium">{p.nama}</td>
                  <td className="p-3 text-right">Rp {p.harga_asli.toLocaleString("id-ID")}</td>
                  <td className="p-3 text-center font-bold">
                    {p.stok_saat_ini} {p.satuan}
                  </td>
                  <td className="p-3 text-right text-emerald-700 font-medium">
                    Rp {(p.stok_saat_ini * p.harga_asli).toLocaleString("id-ID")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Riwayat Setoran */}
        <div className="bg-white rounded-xl border p-4 space-y-2">
          <h2 className="font-semibold text-sm text-slate-800">Riwayat Setoran Diterima</h2>
          <div className="divide-y text-sm">
            {deposits.map((d) => (
              <div key={d.id} className="py-2 flex justify-between">
                <div>
                  <span className="font-mono text-xs text-slate-500 mr-2">{d.tanggal}</span>
                  <span className="text-slate-700">{d.catatan}</span>
                </div>
                <span className="font-bold text-emerald-700">
                  Rp {d.nominal.toLocaleString("id-ID")}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}