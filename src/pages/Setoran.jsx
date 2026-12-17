import React, { useEffect, useState, useMemo, useRef } from "react";
import { useOutletContext } from "react-router-dom";
import { db } from "../firebase";
import {
  collection,
  onSnapshot,
  addDoc,
  deleteDoc,
  doc,
  serverTimestamp,
  query,
  orderBy,
} from "firebase/firestore";
import { toJpeg } from "html-to-image";
import {
  Plus,
  Trash2,
  X,
  FileCheck2,
  Download,
  Calendar,
  CheckCircle2,
  Package,
} from "lucide-react";

const todayStr = () => new Date().toISOString().split("T")[0];

const BULAN_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const formatTanggalID = (isoDate) => {
  if (!isoDate || !isoDate.includes("-")) return isoDate || "-";
  const [y, m, d] = isoDate.split("-");
  const idx = parseInt(m, 10) - 1;
  return `${parseInt(d, 10)} ${BULAN_ID[idx] || m} ${y}`;
};

const formatBulanTahunID = (ym) => {
  if (!ym || !ym.includes("-")) return ym || "-";
  const [y, m] = ym.split("-");
  const idx = parseInt(m, 10) - 1;
  return `${BULAN_ID[idx] || m} ${y}`;
};

const getTimestampMs = (ts) => {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (ts.seconds) return ts.seconds * 1000;
  return 0;
};

export default function Setoran() {
  const { isAdmin } = useOutletContext();
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [deposits, setDeposits] = useState([]);

  // Filter per bulan ("YYYY-MM" atau "ALL")
  const [selectedMonth, setSelectedMonth] = useState("");
  const [monthInitialized, setMonthInitialized] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receiptDeposit, setReceiptDeposit] = useState(null);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);
  const receiptRef = useRef(null);

  const [form, setForm] = useState({
    tanggal: todayStr(),
    metode: "Transfer",
    batch_label: "Stok 1",
    catatan: "",
  });

  useEffect(() => {
    const unsubProd = onSnapshot(
      query(collection(db, "products"), orderBy("kode", "asc")),
      (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const unsubSales = onSnapshot(
      query(collection(db, "sales"), orderBy("tanggal_jual", "asc")),
      (snap) => setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const unsubDep = onSnapshot(
      query(collection(db, "deposits"), orderBy("tanggal", "desc")),
      (snap) => setDeposits(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      unsubProd();
      unsubSales();
      unsubDep();
    };
  }, []);

  // Daftar bulan yang tersedia dari riwayat setoran & penjualan (urut terbaru)
  const availableMonths = useMemo(() => {
    const monthSet = new Set();
    const currentYM = todayStr().slice(0, 7);
    monthSet.add(currentYM);

    deposits.forEach((d) => {
      if (d.tanggal && d.tanggal.length >= 7) {
        monthSet.add(d.tanggal.slice(0, 7));
      }
    });
    sales.forEach((s) => {
      if (
        !s.is_gratis &&
        s.status === "Lunas" &&
        s.tanggal_jual &&
        s.tanggal_jual.length >= 7
      ) {
        monthSet.add(s.tanggal_jual.slice(0, 7));
      }
    });

    return Array.from(monthSet).sort((a, b) => b.localeCompare(a));
  }, [deposits, sales]);

  // Default ke bulan terbaru yang memiliki setoran, atau bulan berjalan
  useEffect(() => {
    if (!monthInitialized && availableMonths.length > 0) {
      const latestDepositMonth = deposits.find(
        (d) => d.tanggal && d.tanggal.length >= 7
      )?.tanggal.slice(0, 7);
      setSelectedMonth(latestDepositMonth || availableMonths[0]);
      setMonthInitialized(true);
    }
  }, [availableMonths, deposits, monthInitialized]);

  // Hitung otomatis barang keluar/terjual (berbayar, tanpa melihat lunas/cicil/belum lunas)
  // yang siap disetor setelah setoran sebelumnya
  const readyToDeposit = useMemo(() => {
    // Cek apakah semua riwayat setoran sudah memiliki rincian item
    const hasLegacyGlobalDeposit = deposits.some(
      (d) => !Array.isArray(d.items) || d.items.length === 0
    );

    // Cari batas waktu setoran terakhir jika ada setoran lama tanpa rincian item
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

    // 1. Akumulasi seluruh barang berbayar yang keluar/terjual (abaikan status lunas/belum lunas)
    const soldMap = {};
    sales.forEach((s) => {
      if (s.is_gratis || s.status !== "Lunas") return;

      // Jika memakai mode cutoff setoran lama tanpa item, hanya hitung penjualan setelah setoran terakhir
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
          soldMap[pid] = {
            product_id: it.product_id || "",
            kode: it.kode || prodMaster?.kode || "",
            nama: it.nama || prodMaster?.nama || "",
            satuan: it.satuan || prodMaster?.satuan || "slop",
            harga_asli: hargaAsli,
            sold_qty: 0,
          };
        }
        soldMap[pid].sold_qty += Number(it.qty) || 0;
      });
    });

    // 2. Kurangi dengan jumlah barang yang sudah pernah disetorkan (jika tidak memakai mode cutoff global)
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

    // 3. Susun daftar item yang siap disetor saat ini
    const items = Object.entries(soldMap)
      .map(([pid, info]) => {
        const alreadyDeposited = depositedQtyMap[pid] || 0;
        const remainingQty = Math.max(0, info.sold_qty - alreadyDeposited);
        return {
          product_id: info.product_id,
          kode: info.kode,
          nama: info.nama,
          satuan: info.satuan,
          qty: remainingQty,
          harga_asli: info.harga_asli,
          jumlah_uang: remainingQty * info.harga_asli,
        };
      })
      .filter((it) => it.qty > 0)
      .sort((a, b) => (a.kode || "").localeCompare(b.kode || ""));

    const totalQty = items.reduce((sum, i) => sum + i.qty, 0);
    const totalNominal = items.reduce((sum, i) => sum + i.jumlah_uang, 0);

    return { items, totalQty, totalNominal };
  }, [sales, deposits, products]);

  // Metrik keseluruhan (semua waktu)
  // Metrik keseluruhan (semua waktu - hanya transaksi berbayar yang sudah Lunas)
  const totalWajibSetorAll = useMemo(
    () =>
      sales
        .filter((s) => !s.is_gratis && s.status === "Lunas")
        .reduce((sum, s) => sum + (Number(s.total_harga_asli) || 0), 0),
    [sales]
  );

  const totalSudahDisetorAll = useMemo(
    () => deposits.reduce((sum, d) => sum + (Number(d.nominal) || 0), 0),
    [deposits]
  );

  // Filter riwayat setoran per bulan
  const filteredDeposits = useMemo(() => {
    if (!selectedMonth || selectedMonth === "ALL") return deposits;
    return deposits.filter(
      (d) => d.tanggal && d.tanggal.startsWith(selectedMonth)
    );
  }, [deposits, selectedMonth]);

  const totalDisetorBulanIni = useMemo(
    () =>
      filteredDeposits.reduce((sum, d) => sum + (Number(d.nominal) || 0), 0),
    [filteredDeposits]
  );

  const openAutoDepositModal = () => {
    setForm({
      tanggal: todayStr(),
      metode: "Transfer",
      batch_label: deposits[0]?.batch_label || "Stok 1",
      catatan: "",
    });
    setShowAddModal(true);
  };

  const handleSaveAutoDeposit = async (e) => {
    e.preventDefault();
    if (readyToDeposit.items.length === 0 || readyToDeposit.totalNominal <= 0) {
      alert("Belum ada barang terjual/keluar baru yang siap disetor.");
      return;
    }

    try {
      setSaving(true);
      await addDoc(collection(db, "deposits"), {
        tanggal: form.tanggal,
        nominal: readyToDeposit.totalNominal,
        total_hitung_item: readyToDeposit.totalNominal,
        metode: form.metode,
        batch_label: form.batch_label.trim() || "Stok 1",
        catatan: form.catatan.trim() || "-",
        items: readyToDeposit.items,
        created_at: serverTimestamp(),
      });
      setShowAddModal(false);
    } catch (err) {
      alert("Gagal menyimpan setoran: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadReceiptJPG = async () => {
    if (!receiptRef.current || !receiptDeposit) return;
    try {
      setDownloadingReceipt(true);
      const dataUrl = await toJpeg(receiptRef.current, {
        quality: 0.95,
        backgroundColor: "#ffffff",
        pixelRatio: 2,
      });
      const link = document.createElement("a");
      link.download = `Bukti-Setoran-DMagnus-${
        receiptDeposit.tanggal || todayStr()
      }.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      alert("Gagal mengunduh gambar bukti setoran: " + err.message);
    } finally {
      setDownloadingReceipt(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header Halaman */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">
            Laporan & Riwayat Setoran ke Toko
          </h1>
          <p className="text-sm text-slate-500">
            Otomatis menghitung barang keluar/terjual yang siap disetor per periode bulan
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={openAutoDepositModal}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 shadow-sm w-fit"
          >
            <Plus size={18} />
            Setor Sekarang
            {readyToDeposit.totalNominal > 0 && (
              <span className="ml-1 bg-emerald-800/70 text-emerald-100 text-xs px-2 py-0.5 rounded-full">
                Rp {readyToDeposit.totalNominal.toLocaleString("id-ID")}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Ringkasan 3 Kartu */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-amber-50 p-4 rounded-xl border border-amber-200">
          <p className="text-xs text-amber-800 font-medium">
            Siap Disetor (Terjual Lunas Terbaru)
          </p>
          <p className="text-lg font-bold text-amber-950 mt-0.5">
            Rp {readyToDeposit.totalNominal.toLocaleString("id-ID")}
          </p>
          <p className="text-[11px] text-amber-700 mt-1">
            {readyToDeposit.items.length} jenis barang ({readyToDeposit.totalQty} item) belum disetor
          </p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">
            Disetor ({selectedMonth === "ALL" ? "Semua Bulan" : formatBulanTahunID(selectedMonth)})
          </p>
          <p className="text-lg font-bold text-emerald-700 mt-0.5">
            Rp {totalDisetorBulanIni.toLocaleString("id-ID")}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {filteredDeposits.length} kali penyetoran pada periode ini
          </p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">Akumulasi Total Sudah Disetor</p>
          <p className="text-lg font-bold text-slate-800 mt-0.5">
            Rp {totalSudahDisetorAll.toLocaleString("id-ID")}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Dari total kewajiban Rp {totalWajibSetorAll.toLocaleString("id-ID")}
          </p>
        </div>
      </div>

      {/* Panel Pratinjau Barang Siap Disetor (Otomatis) */}
      {isAdmin && readyToDeposit.items.length > 0 && (
        <div className="bg-white rounded-xl border border-amber-200 overflow-hidden shadow-sm">
          <div className="bg-amber-50/80 px-4 py-3 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package size={16} className="text-amber-700" />
              <div>
                <h2 className="text-xs font-bold text-amber-950 uppercase tracking-wide">
                  Daftar Barang Siap untuk Disetor (Otomatis)
                </h2>
                <p className="text-[11px] text-amber-800">
                  Berdasarkan barang keluar/terjual setelah penyetoran terakhir
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openAutoDepositModal}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 shadow-sm"
            >
              <CheckCircle2 size={14} /> Proses & Simpan Setoran
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b">
                <tr>
                  <th className="py-2 px-4 w-10">No</th>
                  <th className="py-2 px-3">Nama Barang</th>
                  <th className="py-2 px-3 text-center">Jumlah Barang</th>
                  <th className="py-2 px-3 text-right">Harga Asli</th>
                  <th className="py-2 px-4 text-right">Jumlah Uang Wajib Setor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {readyToDeposit.items.map((it, idx) => (
                  <tr key={idx} className="hover:bg-amber-50/30">
                    <td className="py-2 px-4 text-slate-400">{idx + 1}</td>
                    <td className="py-2 px-3 font-medium text-slate-800">
                      <span className="font-mono text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded mr-1.5">
                        {it.kode}
                      </span>
                      {it.nama}
                    </td>
                    <td className="py-2 px-3 text-center font-semibold text-slate-700">
                      {it.qty} {it.satuan}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-500">
                      Rp {it.harga_asli.toLocaleString("id-ID")}
                    </td>
                    <td className="py-2 px-4 text-right font-semibold text-amber-900">
                      Rp {it.jumlah_uang.toLocaleString("id-ID")}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-amber-50/60 border-t border-amber-200 font-bold">
                <tr>
                  <td colSpan={2} className="py-2.5 px-4 text-amber-950">
                    Total Siap Setor ({readyToDeposit.totalQty} item)
                  </td>
                  <td className="py-2.5 px-3 text-center text-amber-950">
                    {readyToDeposit.totalQty}
                  </td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-4 text-right text-sm text-amber-950">
                    Rp {readyToDeposit.totalNominal.toLocaleString("id-ID")}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Filter Halaman Per Bulan */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
        <label
          htmlFor="depositMonthFilter"
          className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
        >
          <Calendar size={15} className="text-emerald-600" />
          Periode Laporan Setoran:
        </label>
        <select
          id="depositMonthFilter"
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 focus:outline-none focus:border-emerald-500"
        >
          {availableMonths.map((ym) => (
            <option key={ym} value={ym}>
              {formatBulanTahunID(ym)}
            </option>
          ))}
          <option value="ALL">Semua Bulan ({deposits.length} Setoran)</option>
        </select>
      </div>

      {/* Daftar Riwayat Setoran Bulanan Berformat Laporan Resmi */}
      <div className="space-y-4">
        {filteredDeposits.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-400">
            Belum ada catatan penyetoran pada bulan{" "}
            <strong className="text-slate-600">
              {selectedMonth === "ALL" ? "ini" : formatBulanTahunID(selectedMonth)}
            </strong>
            .
          </div>
        ) : (
          filteredDeposits.map((d, index) => {
            const hasItems = Array.isArray(d.items) && d.items.length > 0;
            const totalQty = hasItems
              ? d.items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0)
              : 0;

            return (
              <div
                key={d.id}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm"
              >
                {/* Header Kartu Laporan Setoran */}
                <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      #{filteredDeposits.length - index}
                    </span>
                    <span className="text-xs font-semibold text-slate-800">
                      {formatTanggalID(d.tanggal)}
                    </span>
                    <span className="text-[11px] bg-white border border-slate-200 text-slate-700 px-2 py-0.5 rounded font-medium">
                      {d.metode}
                    </span>
                    {d.batch_label && (
                      <span className="text-[11px] bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded font-medium">
                        {d.batch_label}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReceiptDeposit(d)}
                      className="text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition"
                    >
                      <FileCheck2 size={14} /> Bukti Setor
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          window.confirm(
                            "Hapus catatan setoran ini? Barang di dalamnya akan otomatis kembali ke daftar siap setor."
                          ) && deleteDoc(doc(db, "deposits", d.id))
                        }
                        className="text-rose-500 hover:bg-rose-50 border border-rose-200 p-1.5 rounded-lg transition"
                        title="Hapus setoran"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Isi Tabel Rincian Barang Setoran */}
                {hasItems ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50/60 text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="py-2 px-4 w-10">No</th>
                          <th className="py-2 px-3">Nama Barang</th>
                          <th className="py-2 px-3 text-center">Jumlah Barang</th>
                          <th className="py-2 px-3 text-right">Harga Asli</th>
                          <th className="py-2 px-4 text-right">Jumlah Uang Disetor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {d.items.map((it, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/50">
                            <td className="py-2 px-4 text-slate-400">{idx + 1}</td>
                            <td className="py-2 px-3 font-medium text-slate-800">
                              {it.kode ? (
                                <span className="font-mono text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded mr-1.5">
                                  {it.kode}
                                </span>
                              ) : null}
                              {it.nama}
                            </td>
                            <td className="py-2 px-3 text-center font-semibold text-slate-700">
                              {it.qty} {it.satuan || "slop"}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-500">
                              Rp {(Number(it.harga_asli) || 0).toLocaleString("id-ID")}
                            </td>
                            <td className="py-2 px-4 text-right font-semibold text-slate-800">
                              Rp {(Number(it.jumlah_uang) || 0).toLocaleString("id-ID")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-emerald-50/50 border-t border-slate-200 font-semibold">
                        <tr>
                          <td colSpan={2} className="py-2.5 px-4 text-slate-700">
                            Total Setoran ({d.items.length} jenis barang • {totalQty} item)
                          </td>
                          <td className="py-2.5 px-3 text-center text-slate-700">
                            {totalQty}
                          </td>
                          <td className="py-2.5 px-3"></td>
                          <td className="py-2.5 px-4 text-right text-sm font-bold text-emerald-700">
                            Rp {(Number(d.nominal) || 0).toLocaleString("id-ID")}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="px-4 py-3 flex items-center justify-between text-xs">
                    <span className="text-slate-500 italic">
                      Setoran global (sebelum rincian item otomatis)
                    </span>
                    <span className="text-sm font-bold text-emerald-700">
                      Rp {(Number(d.nominal) || 0).toLocaleString("id-ID")}
                    </span>
                  </div>
                )}

                {/* Footer Catatan */}
                {d.catatan && d.catatan !== "-" && (
                  <div className="px-4 py-2 bg-slate-50/40 border-t border-slate-100 text-xs text-slate-600">
                    <span className="font-medium text-slate-500">Catatan:</span>{" "}
                    {d.catatan}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* MODAL KONFIRMASI SETORAN OTOMATIS (TINGGAL KLIK SIMPAN) */}
      {isAdmin && showAddModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSaveAutoDeposit}
            className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="font-bold text-slate-800">
                  Konfirmasi Setoran ke Toko
                </h2>
                <p className="text-xs text-slate-500">
                  Rincian barang keluar/terjual terisi otomatis — tinggal periksa & simpan
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            {readyToDeposit.items.length === 0 ? (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">
                  Tidak ada barang baru yang perlu disetor
                </p>
                <p className="text-xs text-slate-500">
                  Seluruh barang berbayar yang keluar/terjual sudah tercatat dalam riwayat setoran.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Tabel Otomatis Barang Siap Setor */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-emerald-50 px-3.5 py-2 border-b border-emerald-200 text-xs font-semibold text-emerald-900">
                    Rincian Otomatis Barang Siap Setor
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 border-b">
                        <tr>
                          <th className="py-2 px-3">No</th>
                          <th className="py-2 px-3">Nama Barang</th>
                          <th className="py-2 px-3 text-center">Jumlah</th>
                          <th className="py-2 px-3 text-right">Harga Asli</th>
                          <th className="py-2 px-3 text-right">Subtotal Setor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {readyToDeposit.items.map((it, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 text-slate-400">{idx + 1}</td>
                            <td className="py-2 px-3 font-medium text-slate-800">
                              [{it.kode}] {it.nama}
                            </td>
                            <td className="py-2 px-3 text-center font-semibold">
                              {it.qty} {it.satuan}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-500">
                              Rp {it.harga_asli.toLocaleString("id-ID")}
                            </td>
                            <td className="py-2 px-3 text-right font-semibold text-slate-800">
                              Rp {it.jumlah_uang.toLocaleString("id-ID")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-emerald-50/70 border-t font-bold">
                        <tr>
                          <td colSpan={2} className="py-2.5 px-3 text-slate-800">
                            Total Wajib Setor ({readyToDeposit.totalQty} item)
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {readyToDeposit.totalQty}
                          </td>
                          <td className="py-2.5 px-3"></td>
                          <td className="py-2.5 px-3 text-right text-sm text-emerald-800">
                            Rp {readyToDeposit.totalNominal.toLocaleString("id-ID")}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* Metadata Setoran */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-slate-500">Tanggal Setor</label>
                    <input
                      type="date"
                      value={form.tanggal}
                      onChange={(e) =>
                        setForm({ ...form, tanggal: e.target.value })
                      }
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500">Metode Setor</label>
                    <select
                      value={form.metode}
                      onChange={(e) =>
                        setForm({ ...form, metode: e.target.value })
                      }
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1 bg-white"
                    >
                      <option value="Transfer">Transfer</option>
                      <option value="Tunai">Tunai</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500">Kelompok Stok</label>
                    <input
                      type="text"
                      placeholder="Stok 1"
                      value={form.batch_label}
                      onChange={(e) =>
                        setForm({ ...form, batch_label: e.target.value })
                      }
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-500">
                    Catatan Penyetoran (Opsional)
                  </label>
                  <input
                    type="text"
                    placeholder="Mis: Transfer ke rekening toko"
                    value={form.catatan}
                    onChange={(e) =>
                      setForm({ ...form, catatan: e.target.value })
                    }
                    className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 text-sm text-slate-600 rounded-lg"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 text-sm bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 size={16} />
                    {saving ? "Menyimpan..." : "Simpan Setoran"}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* MODAL BUKTI PENYETORAN RESMI (SIAP UNDUH JPG) */}
      {receiptDeposit && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-800 text-sm">
                Pratinjau Bukti Penyetoran Resmi
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadReceiptJPG}
                  disabled={downloadingReceipt}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download size={14} />
                  {downloadingReceipt ? "Memproses..." : "Unduh Bukti (JPG)"}
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptDeposit(null)}
                  className="text-slate-400 hover:text-slate-600 p-1"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Area Dokumen Bukti Penyetoran Resmi */}
            <div
              ref={receiptRef}
              className="bg-white border border-slate-300 rounded-xl p-6 text-slate-800 space-y-5"
            >
              <div className="border-b-2 border-slate-800 pb-3 flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-extrabold tracking-tight text-slate-900 uppercase">
                    D'MAGNUS — KARANGDALEMAN
                  </h2>
                  <p className="text-xs text-slate-600">
                    Laporan & Bukti Penyetoran Hasil Penjualan ke Toko
                  </p>
                </div>
                <div className="text-right text-xs">
                  <span className="inline-block bg-emerald-100 text-emerald-900 font-bold px-2.5 py-1 rounded">
                    BUKTI SETORAN
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500">Tanggal Setor:</span>
                  <p className="font-bold text-slate-800">
                    {formatTanggalID(receiptDeposit.tanggal)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Metode Pembayaran:</span>
                  <p className="font-bold text-slate-800">
                    {receiptDeposit.metode}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Kelompok Stok:</span>
                  <p className="font-bold text-slate-800">
                    {receiptDeposit.batch_label || "-"}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Keterangan:</span>
                  <p className="font-semibold text-slate-800">
                    {receiptDeposit.catatan || "-"}
                  </p>
                </div>
              </div>

              <div>
                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700">
                      <th className="border border-slate-300 py-2 px-2.5 text-center w-10">
                        No
                      </th>
                      <th className="border border-slate-300 py-2 px-2.5 text-left">
                        Nama Barang
                      </th>
                      <th className="border border-slate-300 py-2 px-2.5 text-center">
                        Jumlah
                      </th>
                      <th className="border border-slate-300 py-2 px-2.5 text-right">
                        Harga Asli
                      </th>
                      <th className="border border-slate-300 py-2 px-2.5 text-right">
                        Jumlah Disetor
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.isArray(receiptDeposit.items) &&
                    receiptDeposit.items.length > 0 ? (
                      receiptDeposit.items.map((it, i) => (
                        <tr key={i}>
                          <td className="border border-slate-300 py-1.5 px-2.5 text-center">
                            {i + 1}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2.5 font-medium">
                            {it.kode ? `[${it.kode}] ` : ""}
                            {it.nama}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2.5 text-center">
                            {it.qty} {it.satuan || "slop"}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2.5 text-right">
                            Rp{" "}
                            {(Number(it.harga_asli) || 0).toLocaleString(
                              "id-ID"
                            )}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2.5 text-right font-semibold">
                            Rp{" "}
                            {(Number(it.jumlah_uang) || 0).toLocaleString(
                              "id-ID"
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={4}
                          className="border border-slate-300 py-2 px-2.5 text-slate-600"
                        >
                          Penyetoran hasil penjualan (
                          {receiptDeposit.batch_label || "Umum"})
                        </td>
                        <td className="border border-slate-300 py-2 px-2.5 text-right font-semibold">
                          Rp{" "}
                          {(Number(receiptDeposit.nominal) || 0).toLocaleString(
                            "id-ID"
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-emerald-50 font-bold text-slate-900">
                      <td
                        colSpan={4}
                        className="border border-slate-300 py-2.5 px-2.5 text-right uppercase"
                      >
                        Total Uang Disetor
                      </td>
                      <td className="border border-slate-300 py-2.5 px-2.5 text-right text-sm text-emerald-800">
                        Rp{" "}
                        {(Number(receiptDeposit.nominal) || 0).toLocaleString(
                          "id-ID"
                        )}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="grid grid-cols-2 gap-6 pt-4 text-xs text-center">
                <div>
                  <p className="text-slate-500">Yang Menyetor (Penyalur),</p>
                  <div className="h-14" />
                  <p className="font-bold text-slate-800 underline">
                    D'Magnus Karangdaleman
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Penerima (Pihak Toko),</p>
                  <div className="h-14" />
                  <p className="font-bold text-slate-800">
                    ( .................................... )
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}