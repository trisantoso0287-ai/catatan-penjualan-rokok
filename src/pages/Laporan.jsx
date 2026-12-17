import React, { useEffect, useState, useRef, useMemo } from "react";
import { useOutletContext } from "react-router-dom";
import { db } from "../firebase";
import { collection, onSnapshot } from "firebase/firestore";
import { toJpeg } from "html-to-image";
import { ImageDown, Printer, FileText, Wallet, Gift, Users } from "lucide-react";

const getTimestampMs = (ts) => {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (ts.seconds) return ts.seconds * 1000;
  return 0;
};

export default function Laporan() {
  const { isAdmin } = useOutletContext();
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [stockLogs, setStockLogs] = useState([]);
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
    const u4 = onSnapshot(collection(db, "stock_logs"), (s) =>
      setStockLogs(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  // Rekap Stok Awal, Terjual, Keluar Gratis, dan Sisa Stok per Produk
  const allProductSummary = useMemo(() => {
    const sortedProducts = [...products].sort((a, b) =>
      (a.kode || "").localeCompare(b.kode || "")
    );

    return sortedProducts.map((p) => {
      const isFreeProd = Boolean(p.is_gratis || (Number(p.harga_asli) || 0) === 0);
      const hargaAsli = isFreeProd ? 0 : Number(p.harga_asli) || 0;

      let qtyTerjualLunas = 0;
      let qtyBelumLunas = 0;
      let totalHargaAsliLunas = 0;
      let qtyKeluarGratisFromSales = 0;

      sales.forEach((s) => {
        const isGratisTx = Boolean(s.is_gratis);
        const isLunas = s.status === "Lunas";
        (s.items || []).forEach((it) => {
          if (it.product_id === p.id) {
            const qty = Number(it.qty) || 0;
            if (isGratisTx) {
              qtyKeluarGratisFromSales += qty;
            } else if (isLunas) {
              qtyTerjualLunas += qty;
              totalHargaAsliLunas += Number(it.subtotal_asli) || qty * hargaAsli;
            } else {
              qtyBelumLunas += qty;
            }
          }
        });
      });

      const qtyTerjual = qtyTerjualLunas + qtyBelumLunas;

      let totalMasukLogs = 0;
      let qtyKeluarManualLogs = 0;
      let qtyReturRusakLogs = 0;

      stockLogs.forEach((log) => {
        if (log.product_id !== p.id) return;
        const qty = Number(log.qty) || 0;
        if (log.tipe === "masuk") {
          totalMasukLogs += qty;
        } else if (log.tipe === "sampel") {
          if (!log.sale_id) {
            qtyKeluarManualLogs += qty;
          }
        } else if (log.tipe === "retur" || log.tipe === "rusak") {
          qtyReturRusakLogs += qty;
        }
      });

      const qtyKeluarGratis = qtyKeluarGratisFromSales + qtyKeluarManualLogs;
      const sisaStok = Number(p.stok_saat_ini) || 0;

      const stokAwal =
        totalMasukLogs > 0
          ? totalMasukLogs
          : sisaStok + qtyTerjual + qtyKeluarGratis + qtyReturRusakLogs;

      const sisaStokTermasukCicil = Math.max(0, stokAwal - qtyTerjualLunas);

      return {
        ...p,
        isFreeProd,
        harga_asli: hargaAsli,
        stokAwal,
        qtyTerjual,
        qtyTerjualLunas,
        qtyBelumLunas,
        qtyKeluarGratis,
        sisaStokTermasukCicil,
        totalHargaAsli: totalHargaAsliLunas,
        nilaiSisaStok: sisaStokTermasukCicil * hargaAsli,
      };
    });
  }, [products, sales, stockLogs]);

  // Pisahkan produk berbayar vs produk gratis (hanya yang sisa stoknya > 0)
  const paidSummary = useMemo(
    () =>
      allProductSummary.filter(
        (p) => !p.isFreeProd && (Number(p.stok_saat_ini) || 0) > 0
      ),
    [allProductSummary]
  );

  const freeSummary = useMemo(
    () =>
      allProductSummary.filter(
        (p) => p.isFreeProd && (Number(p.stok_saat_ini) || 0) > 0
      ),
    [allProductSummary]
  );

  // Daftar Penerima Barang Gratis (dari transaksi Barang Keluar + log sampel manual)
  const daftarPenerimaGratis = useMemo(() => {
    const rows = [];

    sales
      .filter((s) => Boolean(s.is_gratis))
      .forEach((s) => {
        const itemList = (s.items || []).map(
          (i) => `${i.kode} - ${i.nama} (${i.qty} ${i.satuan || ""})`.trim()
        );
        const totalQty = (s.items || []).reduce((acc, i) => acc + (Number(i.qty) || 0), 0);
        rows.push({
          id: `sale_${s.id}`,
          tanggal: s.tanggal_jual || "-",
          penerima: s.nama_pembeli || "Tanpa Nama",
          keterangan: s.keterangan_gratis || "Barang Keluar Gratis",
          barangText: itemList.join(", "),
          totalQty,
        });
      });

    stockLogs
      .filter((l) => l.tipe === "sampel" && !l.sale_id)
      .forEach((l) => {
        rows.push({
          id: `log_${l.id}`,
          tanggal: l.tanggal || "-",
          penerima: l.catatan && l.catatan !== "-" ? l.catatan : "Sampel / Promosi",
          keterangan: l.batch_label || "Sampel Stok",
          barangText: `${l.kode} - ${l.nama} (${l.qty})`,
          totalQty: Number(l.qty) || 0,
        });
      });

    return rows.sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));
  }, [sales, stockLogs]);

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

  const totalSudahDisetor = deposits.reduce((sum, d) => sum + (Number(d.nominal) || 0), 0);
  const totalNilaiSisaStok = paidSummary.reduce((sum, p) => sum + p.nilaiSisaStok, 0);

  const daftarUtang = sales.filter((s) => !s.is_gratis && s.status !== "Lunas");
  const totalPiutang = daftarUtang.reduce((sum, s) => sum + (Number(s.sisa_utang) || 0), 0);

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
        className="bg-white p-6 rounded-xl border border-slate-200 space-y-6 shadow-sm"
      >
        <div className="border-b pb-3 flex justify-between items-start">
          <div>
            <h2 className="text-lg font-bold text-slate-900">D'MAGNUS — KARANGDALEMAN</h2>
            <p className="text-xs text-slate-500">
              {tab === "distributor"
                ? "Laporan Penjualan (Harga Asli), Pergerakan Stok & Distribusi Barang Gratis"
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
            {/* BAGIAN A: TABEL BARANG BERBAYAR (MEMILIKI NILAI PENJUALAN) */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                1. Rekap Penjualan & Stok Berbayar (Wajib Setor)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-y">
                      <th className="p-2">Kode</th>
                      <th className="p-2">Nama Barang</th>
                      <th className="p-2 text-right">Harga Asli</th>
                     <th className="p-2 text-center">Stok Awal</th>
                      <th className="p-2 text-center">Lunas</th>
                      <th className="p-2 text-center">Cicil/Utang</th>
                      <th className="p-2 text-right">Nilai Lunas</th>
                      <th className="p-2 text-center">Stok Real</th>
                      <th className="p-2 text-center">Sisa Stok Termasuk Cicil</th>
                      <th className="p-2 text-right">Nilai Sisa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {paidSummary.length === 0 ? (
                      <tr>
                        <td colSpan="10" className="p-4 text-center text-slate-400">
                          Belum ada produk berbayar.
                        </td>
                      </tr>
                    ) : (
                      paidSummary.map((p) => (
                        <tr key={p.id}>
                          <td className="p-2 font-mono font-semibold">{p.kode}</td>
                          <td className="p-2 font-medium">{p.nama}</td>
                          <td className="p-2 text-right">
                            Rp {p.harga_asli.toLocaleString("id-ID")}
                          </td>
                          <td className="p-2 text-center font-medium text-slate-700">
                            {p.stokAwal}
                          </td>
                          <td className="p-2 text-center font-semibold text-emerald-700">
                            {p.qtyTerjualLunas}
                          </td>
                          <td className="p-2 text-center font-semibold text-rose-600">
                            {p.qtyBelumLunas}
                          </td>
                          <td className="p-2 text-right text-amber-800 font-medium">
                            Rp {p.totalHargaAsli.toLocaleString("id-ID")}
                          </td>
                          <td className="p-2 text-center font-bold">
                            {p.stok_saat_ini || 0} {p.satuan}
                          </td>
                          <td className="p-2 text-center font-bold text-blue-700">
                            {p.sisaStokTermasukCicil} {p.satuan}
                          </td>
                          <td className="p-2 text-right text-emerald-700 font-medium">
                            Rp {p.nilaiSisaStok.toLocaleString("id-ID")}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
                <div className="bg-amber-50 p-3 rounded-lg border border-amber-100">
                  <span className="text-amber-800">Wajib Disetor</span>
                  <p className="font-bold text-amber-950 text-sm mt-0.5">
                    Rp {totalWajibSetor.toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="bg-emerald-50 p-3 rounded-lg border border-emerald-100">
                  <span className="text-emerald-700">Sudah Disetor</span>
                  <p className="font-bold text-emerald-900 text-sm mt-0.5">
                    Rp {totalSudahDisetor.toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="bg-blue-50 p-3 rounded-lg border border-blue-100">
                  <span className="text-blue-700">Nilai Sisa Stok</span>
                  <p className="font-bold text-blue-950 text-sm mt-0.5">
                    Rp {totalNilaiSisaStok.toLocaleString("id-ID")}
                  </p>
                </div>
              </div>
            </div>

            {/* BAGIAN B: TABEL BARANG GRATIS / BONUS (TERPISAH) */}
            {(freeSummary.length > 0 || daftarPenerimaGratis.length > 0) && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-purple-800 flex items-center gap-1.5">
                    <Gift size={14} /> 2. Rekap Stok Barang Gratis / Bonus (Non-Setor)
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-purple-50 text-purple-900 border-y border-purple-200">
                          <th className="p-2">Kode</th>
                          <th className="p-2">Nama Barang</th>
                          <th className="p-2 text-center">Stok Awal</th>
                          <th className="p-2 text-center">Keluar Gratis</th>
                          <th className="p-2 text-center">Sisa Stok</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {freeSummary.length === 0 ? (
                          <tr>
                            <td colSpan="5" className="p-3 text-center text-slate-400">
                              Tidak ada stok barang gratis.
                            </td>
                          </tr>
                        ) : (
                          freeSummary.map((p) => (
                            <tr key={p.id}>
                              <td className="p-2 font-mono font-semibold text-slate-700">
                                {p.kode}
                              </td>
                              <td className="p-2 font-medium text-slate-800">{p.nama}</td>
                              <td className="p-2 text-center font-medium text-slate-700">
                                {p.stokAwal} {p.satuan}
                              </td>
                              <td className="p-2 text-center font-semibold text-purple-700">
                                {p.qtyKeluarGratis} {p.satuan}
                              </td>
                              <td className="p-2 text-center font-bold text-slate-800">
                                {p.stok_saat_ini || 0} {p.satuan}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* BAGIAN C: DAFTAR PENERIMA BARANG GRATIS */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Users size={14} className="text-purple-700" /> 3. Daftar Penerima Barang Gratis / Sampel
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-100 text-slate-700 border-y">
                          <th className="p-2">Tanggal</th>
                          <th className="p-2">Penerima / Acara</th>
                          <th className="p-2">Keterangan</th>
                          <th className="p-2">Barang Diterima</th>
                          <th className="p-2 text-center">Total Qty</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {daftarPenerimaGratis.length === 0 ? (
                          <tr>
                            <td colSpan="5" className="p-3 text-center text-slate-400">
                              Belum ada catatan penerima barang gratis.
                            </td>
                          </tr>
                        ) : (
                          daftarPenerimaGratis.map((row) => (
                            <tr key={row.id}>
                              <td className="p-2 font-mono whitespace-nowrap">{row.tanggal}</td>
                              <td className="p-2 font-medium text-slate-800">{row.penerima}</td>
                              <td className="p-2 text-slate-600">{row.keterangan}</td>
                              <td className="p-2 text-slate-700">{row.barangText}</td>
                              <td className="p-2 text-center font-semibold text-purple-700">
                                {row.totalQty}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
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