import React, { useEffect, useState, useRef } from "react";
import { useOutletContext } from "react-router-dom";
import { db } from "../firebase";
import { collection, onSnapshot } from "firebase/firestore";
import { toJpeg } from "html-to-image";
import { ImageDown, Printer, FileText, Wallet } from "lucide-react";

export default function Laporan() {
  const { isAdmin } = useOutletContext();
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [tab, setTab] = useState("distributor"); // distributor | utang
  const reportRef = useRef(null);

  useEffect(() => {
    const u1 = onSnapshot(collection(db, "products"), (s) =>
      setProducts(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "sales"), (s) =>
      setSales(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(collection(db, "deposits"), (s) =>
      setDeposits(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  // Rekap Barang Terjual (Harga Asli) per Produk
  const soldSummary = products.map((p) => {
    let qtyTerjual = 0;
    let totalHargaAsli = 0;
    sales.forEach((s) => {
      (s.items || []).forEach((it) => {
        if (it.product_id === p.id) {
          qtyTerjual += it.qty || 0;
          totalHargaAsli += it.subtotal_asli || (it.qty || 0) * (p.harga_asli || 0);
        }
      });
    });
    return {
      ...p,
      qtyTerjual,
      totalHargaAsli,
      nilaiSisaStok: (p.stok_saat_ini || 0) * (p.harga_asli || 0),
    };
  });

  const totalWajibSetor = sales.reduce((sum, s) => sum + (s.total_harga_asli || 0), 0);
  const totalSudahDisetor = deposits.reduce((sum, d) => sum + (d.nominal || 0), 0);
  const sisaSetor = Math.max(0, totalWajibSetor - totalSudahDisetor);
  const totalNilaiSisaStok = soldSummary.reduce((sum, p) => sum + p.nilaiSisaStok, 0);

  const daftarUtang = sales.filter((s) => s.status !== "Lunas");
  const totalPiutang = daftarUtang.reduce((sum, s) => sum + (s.sisa_utang || 0), 0);

  const handleDownloadJPG = async () => {
    if (!reportRef.current) return;
    try {
      const dataUrl = await toJpeg(reportRef.current, {
        quality: 0.95,
        backgroundColor: "#ffffff",
      });
      const link = document.createElement("a");
      link.download = `DMagnus-${tab}-${new Date().toISOString().split("T")[0]}.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      alert("Gagal mengunduh JPG: " + err.message);
    }
  };

  const handlePrintPDF = () => {
    window.print();
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header & Tombol Aksi (Disembunyikan saat Print PDF) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Laporan & Export</h1>
          <p className="text-sm text-slate-500">Unduh sebagai JPG (WhatsApp) atau PDF (Cetak)</p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleDownloadJPG}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <ImageDown size={15} /> Unduh JPG
            </button>
            <button
              onClick={handlePrintPDF}
              className="bg-slate-800 hover:bg-slate-700 text-white px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Printer size={15} /> Simpan PDF / Cetak
            </button>
          </div>
        )}
      </div>

      {/* Switch Tab Laporan */}
      <div className="flex bg-slate-200 p-1 rounded-xl w-fit print:hidden">
        <button
          onClick={() => setTab("distributor")}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 ${
            tab === "distributor" ? "bg-white text-slate-800 shadow-sm" : "text-slate-600"
          }`}
        >
          <FileText size={14} /> Laporan Distributor (Harga Asli)
        </button>
        <button
          onClick={() => setTab("utang")}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 ${
            tab === "utang" ? "bg-white text-rose-700 shadow-sm" : "text-slate-600"
          }`}
        >
          <Wallet size={14} /> Daftar Utang (Piutang)
        </button>
      </div>

      {/* Area yang akan di-Export ke JPG / PDF */}
      <div
        ref={reportRef}
        className="bg-white p-6 rounded-xl border border-slate-200 space-y-5 shadow-sm"
      >
        <div className="border-b pb-3 flex justify-between items-start">
          <div>
            <h2 className="text-lg font-bold text-slate-900">D'MAGNUS — KARANGDALEMAN</h2>
            <p className="text-xs text-slate-500">
              {tab === "distributor"
                ? "Laporan Penjualan (Harga Asli) & Sisa Stok Konsinyasi"
                : "Daftar Piutang / Utang Pembeli Belum Lunas"}
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Tanggal: {new Date().toLocaleDateString("id-ID")}
          </span>
        </div>

        {/* ISI TAB 1: LAPORAN DISTRIBUTOR */}
        {tab === "distributor" && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-y">
                    <th className="p-2">Kode</th>
                    <th className="p-2">Nama Barang</th>
                    <th className="p-2 text-right">Harga Asli</th>
                    <th className="p-2 text-center">Terjual</th>
                    <th className="p-2 text-right">Nilai Terjual</th>
                    <th className="p-2 text-center">Sisa Stok</th>
                    <th className="p-2 text-right">Nilai Sisa</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {soldSummary.map((p) => (
                    <tr key={p.id}>
                      <td className="p-2 font-mono font-semibold">{p.kode}</td>
                      <td className="p-2 font-medium">{p.nama}</td>
                      <td className="p-2 text-right">Rp {p.harga_asli.toLocaleString("id-ID")}</td>
                      <td className="p-2 text-center font-semibold">{p.qtyTerjual}</td>
                      <td className="p-2 text-right text-amber-800 font-medium">
                        Rp {p.totalHargaAsli.toLocaleString("id-ID")}
                      </td>
                      <td className="p-2 text-center font-bold">
                        {p.stok_saat_ini} {p.satuan}
                      </td>
                      <td className="p-2 text-right text-emerald-700 font-medium">
                        Rp {p.nilaiSisaStok.toLocaleString("id-ID")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t text-xs">
              <div className="bg-slate-50 p-3 rounded-lg">
                <span className="text-slate-500">Total Wajib Setor</span>
                <p className="font-bold text-slate-900 text-sm mt-0.5">
                  Rp {totalWajibSetor.toLocaleString("id-ID")}
                </p>
              </div>
              <div className="bg-emerald-50 p-3 rounded-lg">
                <span className="text-emerald-700">Sudah Disetor</span>
                <p className="font-bold text-emerald-900 text-sm mt-0.5">
                  Rp {totalSudahDisetor.toLocaleString("id-ID")}
                </p>
              </div>
              <div className="bg-amber-50 p-3 rounded-lg">
                <span className="text-amber-800">Sisa Wajib Setor</span>
                <p className="font-bold text-amber-950 text-sm mt-0.5">
                  Rp {sisaSetor.toLocaleString("id-ID")}
                </p>
              </div>
              <div className="bg-blue-50 p-3 rounded-lg">
                <span className="text-blue-700">Nilai Sisa Stok</span>
                <p className="font-bold text-blue-950 text-sm mt-0.5">
                  Rp {totalNilaiSisaStok.toLocaleString("id-ID")}
                </p>
              </div>
            </div>
          </>
        )}

        {/* ISI TAB 2: DAFTAR UTANG */}
        {tab === "utang" && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-y">
                    <th className="p-2">Tgl Jual</th>
                    <th className="p-2">Pembeli</th>
                    <th className="p-2">Barang</th>
                    <th className="p-2 text-right">Tagihan</th>
                    <th className="p-2 text-right">Dibayar</th>
                    <th className="p-2 text-right">Sisa Utang</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {daftarUtang.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="p-4 text-center text-slate-400">
                        Tidak ada piutang berjalan.
                      </td>
                    </tr>
                  ) : (
                    daftarUtang.map((s) => (
                      <tr key={s.id}>
                        <td className="p-2 font-mono">{s.tanggal_jual}</td>
                        <td className="p-2 font-medium">{s.nama_pembeli}</td>
                        <td className="p-2">
                          {(s.items || []).map((i) => `${i.kode}×${i.qty}`).join(", ")}
                        </td>
                        <td className="p-2 text-right">
                          Rp {(s.total_tagihan || 0).toLocaleString("id-ID")}
                        </td>
                        <td className="p-2 text-right text-emerald-700">
                          Rp {(s.total_dibayar || 0).toLocaleString("id-ID")}
                        </td>
                        <td className="p-2 text-right font-bold text-rose-700">
                          Rp {(s.sisa_utang || 0).toLocaleString("id-ID")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-3 border-t">
              <div className="bg-rose-50 border border-rose-200 px-4 py-2 rounded-lg text-right">
                <span className="text-xs text-rose-700">Total Sisa Piutang</span>
                <p className="text-base font-bold text-rose-900">
                  Rp {totalPiutang.toLocaleString("id-ID")}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}