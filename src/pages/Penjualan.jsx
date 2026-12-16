import React, { useState, useEffect, useMemo } from "react";
import { useOutletContext } from "react-router-dom";
import { db } from "../firebase";
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  runTransaction,
  serverTimestamp,
  query,
  orderBy,
  where,
  getDocs,
} from "firebase/firestore";
import {
  Plus,
  Trash2,
  MessageSquare,
  ShoppingCart,
  CheckCircle2,
  Pencil,
  X,
  Gift,
  Banknote,
  Filter,
  ChevronLeft,
  ChevronRight,
  Calendar,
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

const formatBulanTahunID = (ym) => {
  if (!ym || !ym.includes("-")) return ym || "-";
  const [y, m] = ym.split("-");
  const idx = parseInt(m, 10) - 1;
  return `${BULAN_ID[idx] || m} ${y}`;
};

export default function Penjualan() {
  const { isAdmin } = useOutletContext();
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);

  // Navigasi Halaman Per Bulan ("YYYY-MM" atau "ALL")
  const [selectedMonth, setSelectedMonth] = useState("");
  const [monthInitialized, setMonthInitialized] = useState(false);

  // Mode utama modal: "jual" (Penjualan) | "gratis" (Barang Keluar)
  const [txMode, setTxMode] = useState("jual");
  // Sub-tab khusus mode Penjualan: "manual" | "wa"
  const [tab, setTab] = useState("manual");
  // Dropdown filter status & jenis transaksi
  const [historyFilter, setHistoryFilter] = useState("all");

  const [form, setForm] = useState({
    tanggal_jual: todayStr(),
    nama_pembeli: "",
    no_wa: "",
    ongkir: "",
    bayar_awal: "",
    lunas_langsung: true,
    keterangan_gratis: "Sampel / Bagi Gratis",
  });
  const [items, setItems] = useState([{ product_id: "", qty: 1, harga_jual: "" }]);
  const [editSale, setEditSale] = useState(null);
  const [waText, setWaText] = useState("");
  const [waPreview, setWaPreview] = useState([]);

  useEffect(() => {
    const unsubProd = onSnapshot(query(collection(db, "products"), orderBy("kode", "asc")), (snap) =>
      setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const unsubSales = onSnapshot(query(collection(db, "sales"), orderBy("tanggal_jual", "desc")), (snap) =>
      setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      unsubProd();
      unsubSales();
    };
  }, []);

  // Daftar bulan unik terurut kronologis (lama -> baru) untuk navigasi << Bulan >>
  const availableMonths = useMemo(() => {
    const monthSet = new Set();
    monthSet.add(todayStr().slice(0, 7));
    sales.forEach((s) => {
      if (s.tanggal_jual && s.tanggal_jual.length >= 7) {
        monthSet.add(s.tanggal_jual.slice(0, 7));
      }
    });
    return Array.from(monthSet).sort((a, b) => a.localeCompare(b));
  }, [sales]);

  useEffect(() => {
    if (!monthInitialized && availableMonths.length > 0) {
      const latestSaleMonth = sales.find(
        (s) => s.tanggal_jual && s.tanggal_jual.length >= 7
      )?.tanggal_jual.slice(0, 7);
      setSelectedMonth(latestSaleMonth || availableMonths[availableMonths.length - 1]);
      setMonthInitialized(true);
    }
  }, [availableMonths, sales, monthInitialized]);

  const currentMonthIdx = availableMonths.indexOf(selectedMonth);
  const prevMonth = currentMonthIdx > 0 ? availableMonths[currentMonthIdx - 1] : null;
  const nextMonth =
    currentMonthIdx >= 0 && currentMonthIdx < availableMonths.length - 1
      ? availableMonths[currentMonthIdx + 1]
      : null;

  // Pisahkan produk berbayar vs gratis (hanya yang sisa stoknya > 0)
  const paidProducts = useMemo(
    () =>
      products.filter(
        (p) => !p.is_gratis && (Number(p.harga_asli) || 0) > 0 && (Number(p.stok_saat_ini) || 0) > 0
      ),
    [products]
  );

  const freeProducts = useMemo(
    () =>
      products.filter(
        (p) => (Boolean(p.is_gratis) || (Number(p.harga_asli) || 0) === 0) && (Number(p.stok_saat_ini) || 0) > 0
      ),
    [products]
  );

  const availableModalProducts = txMode === "gratis" ? freeProducts : paidProducts;

  const openModalWithMode = (mode) => {
    setTxMode(mode);
    setTab("manual");
    setForm({
      tanggal_jual: todayStr(),
      nama_pembeli: "",
      no_wa: "",
      ongkir: "",
      bayar_awal: "",
      lunas_langsung: true,
      keterangan_gratis: "Sampel / Bagi Gratis",
    });
    setItems([{ product_id: "", qty: 1, harga_jual: "" }]);
    setShowAddModal(true);
  };

  const switchModalMode = (mode) => {
    setTxMode(mode);
    if (mode === "gratis") setTab("manual");
    setItems([{ product_id: "", qty: 1, harga_jual: "" }]);
  };

  const saveSaleTransaction = async (salePayload) => {
    await runTransaction(db, async (transaction) => {
      const prodReads = [];
      for (const item of salePayload.items) {
        const ref = doc(db, "products", item.product_id);
        const snap = await transaction.get(ref);
        if (!snap.exists()) throw new Error(`Produk ${item.kode} tidak ditemukan.`);
        const stok = snap.data().stok_saat_ini || 0;
        if (stok < item.qty) throw new Error(`Stok ${item.kode} tidak cukup (sisa ${stok}).`);
        prodReads.push({ ref, newStok: stok - item.qty });
      }

      prodReads.forEach(({ ref, newStok }) => {
        transaction.update(ref, { stok_saat_ini: newStok, updated_at: serverTimestamp() });
      });

      const saleRef = doc(collection(db, "sales"));
      transaction.set(saleRef, { ...salePayload, created_at: serverTimestamp() });

      if (salePayload.is_gratis) {
        for (const item of salePayload.items) {
          const logRef = doc(collection(db, "stock_logs"));
          transaction.set(logRef, {
            sale_id: saleRef.id,
            product_id: item.product_id,
            kode: item.kode,
            nama: item.nama,
            tipe: "sampel",
            is_gratis: true,
            qty: item.qty,
            harga_asli_snapshot: 0,
            tanggal: salePayload.tanggal_jual,
            batch_label: "Barang Keluar",
            catatan: `${salePayload.keterangan_gratis || "Barang Keluar"} — Penerima: ${salePayload.nama_pembeli}`,
            created_at: serverTimestamp(),
          });
        }
      }
    });
  };

  const handleDeleteSale = async (sale) => {
    const label = sale.is_gratis ? "catatan barang keluar" : "transaksi penjualan";
    if (!window.confirm(`Hapus ${label} untuk "${sale.nama_pembeli}"? Stok akan dikembalikan otomatis.`)) return;
    try {
      let relatedLogs = [];
      if (sale.is_gratis) {
        const logSnap = await getDocs(query(collection(db, "stock_logs"), where("sale_id", "==", sale.id)));
        relatedLogs = logSnap.docs.map((d) => d.ref);
      }

      await runTransaction(db, async (transaction) => {
        for (const item of sale.items || []) {
          const prodRef = doc(db, "products", item.product_id);
          const prodSnap = await transaction.get(prodRef);
          if (prodSnap.exists()) {
            transaction.update(prodRef, {
              stok_saat_ini: (prodSnap.data().stok_saat_ini || 0) + (item.qty || 0),
              updated_at: serverTimestamp(),
            });
          }
        }
        relatedLogs.forEach((lRef) => transaction.delete(lRef));
        transaction.delete(doc(db, "sales", sale.id));
      });
    } catch (err) {
      alert("Gagal menghapus: " + err.message);
    }
  };

  const handleUpdateSale = async (e) => {
    e.preventDefault();
    if (!editSale) return;
    const isGratis = Boolean(editSale.is_gratis);
    const ongkirBaru = isGratis ? 0 : Number(editSale.ongkir) || 0;
    const labaBaru = isGratis
      ? 0
      : (editSale.total_tagihan || 0) - (editSale.total_harga_asli || 0) - ongkirBaru;

    await updateDoc(doc(db, "sales", editSale.id), {
      tanggal_jual: editSale.tanggal_jual,
      nama_pembeli: editSale.nama_pembeli.trim(),
      no_wa: (editSale.no_wa || "").trim(),
      ongkir: ongkirBaru,
      keuntungan_bersih: labaBaru,
      ...(isGratis ? { keterangan_gratis: (editSale.keterangan_gratis || "Sampel / Bagi Gratis").trim() } : {}),
    });
    setEditSale(null);
  };

  const detailItems = items
    .map((it) => {
      const prod = availableModalProducts.find((p) => p.id === it.product_id);
      if (!prod) return null;
      const qty = Number(it.qty) || 0;
      const hargaAsliSatuan = txMode === "gratis" ? 0 : Number(prod.harga_asli) || 0;
      const hargaJual = txMode === "gratis" ? 0 : Number(it.harga_jual) || 0;

      return {
        product_id: prod.id,
        kode: prod.kode,
        nama: prod.nama,
        satuan: prod.satuan,
        qty,
        is_gratis_item: txMode === "gratis",
        harga_asli_locked: hargaAsliSatuan,
        harga_jual: hargaJual,
        subtotal_asli: qty * hargaAsliSatuan,
        subtotal_jual: qty * hargaJual,
      };
    })
    .filter(Boolean);

  const totalAsli = detailItems.reduce((s, i) => s + i.subtotal_asli, 0);
  const totalTagihan = detailItems.reduce((s, i) => s + i.subtotal_jual, 0);
  const ongkirNum = txMode === "gratis" ? 0 : Number(form.ongkir) || 0;
  const keuntunganBersih = txMode === "gratis" ? 0 : totalTagihan - totalAsli - ongkirNum;

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (detailItems.length === 0) return alert("Pilih minimal 1 produk.");
    if (detailItems.some((i) => i.qty <= 0)) return alert("Jumlah barang harus lebih dari 0.");

    if (txMode === "gratis") {
      try {
        await saveSaleTransaction({
          is_gratis: true,
          jenis_transaksi: "gratis",
          keterangan_gratis: form.keterangan_gratis.trim() || "Sampel / Bagi Gratis",
          tanggal_jual: form.tanggal_jual,
          nama_pembeli: form.nama_pembeli.trim(),
          no_wa: form.no_wa.trim(),
          items: detailItems,
          ongkir: 0,
          total_harga_asli: 0,
          total_tagihan: 0,
          keuntungan_bersih: 0,
          total_dibayar: 0,
          sisa_utang: 0,
          status: "Barang Keluar",
          tanggal_lunas: form.tanggal_jual,
          riwayat_cicilan: [],
        });
        setShowAddModal(false);
      } catch (err) {
        alert(err.message);
      }
      return;
    }

    const bayar = form.lunas_langsung ? totalTagihan : Number(form.bayar_awal) || 0;
    const sisa = Math.max(0, totalTagihan - bayar);
    const status = sisa === 0 ? "Lunas" : bayar > 0 ? "Cicilan" : "Belum Lunas";

    try {
      await saveSaleTransaction({
        is_gratis: false,
        jenis_transaksi: "penjualan",
        tanggal_jual: form.tanggal_jual,
        nama_pembeli: form.nama_pembeli.trim(),
        no_wa: form.no_wa.trim(),
        items: detailItems,
        ongkir: ongkirNum,
        total_harga_asli: totalAsli,
        total_tagihan: totalTagihan,
        keuntungan_bersih: keuntunganBersih,
        total_dibayar: bayar,
        sisa_utang: sisa,
        status,
        tanggal_lunas: status === "Lunas" ? form.tanggal_jual : null,
        riwayat_cicilan:
          bayar > 0
            ? [{ tanggal: form.tanggal_jual, nominal: bayar, catatan: status === "Lunas" ? "Bayar lunas" : "DP" }]
            : [],
      });
      setForm({
        tanggal_jual: todayStr(),
        nama_pembeli: "",
        no_wa: "",
        ongkir: "",
        bayar_awal: "",
        lunas_langsung: true,
        keterangan_gratis: "Sampel / Bagi Gratis",
      });
      setItems([{ product_id: "", qty: 1, harga_jual: "" }]);
      setShowAddModal(false);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleParseWA = () => {
    const lines = waText.split("\n").map((l) => l.trim()).filter(Boolean);
    const currentYear = new Date().getFullYear();
    const parsed = lines.map((line, idx) => {
      const parts = line.split("|").map((p) => p.trim());
      if (parts.length < 5) return { valid: false, error: `Baris ${idx + 1}: Format kurang lengkap` };
      const [tglRaw, pembeli, itemsRaw, ongkirRaw, bayarRaw, waRaw = ""] = parts;
      let tanggal_jual = todayStr();
      if (tglRaw.includes("/")) {
        const [dd, mm] = tglRaw.split("/");
        tanggal_jual = `${currentYear}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
      } else if (tglRaw.includes("-")) tanggal_jual = tglRaw;

      const parsedItems = [];
      for (const seg of itemsRaw.split(",")) {
        const [kodeRaw, qtyRaw, hargaRaw] = seg.trim().split(":").map((s) => s.trim());
        const prod = paidProducts.find((p) => p.kode.toUpperCase() === (kodeRaw || "").toUpperCase());
        if (!prod) return { valid: false, error: `Baris ${idx + 1}: Kode berbayar "${kodeRaw}" tidak ditemukan` };
        const qty = Number(qtyRaw);
        const harga_jual = Number(hargaRaw);
        if (!qty || isNaN(harga_jual)) return { valid: false, error: `Baris ${idx + 1}: Qty/Harga tidak valid` };
        const hargaAsliSatuan = Number(prod.harga_asli) || 0;

        parsedItems.push({
          product_id: prod.id,
          kode: prod.kode,
          nama: prod.nama,
          satuan: prod.satuan,
          qty,
          harga_asli_locked: hargaAsliSatuan,
          harga_jual,
          subtotal_asli: qty * hargaAsliSatuan,
          subtotal_jual: qty * harga_jual,
        });
      }

      const total_harga_asli = parsedItems.reduce((s, i) => s + i.subtotal_asli, 0);
      const total_tagihan = parsedItems.reduce((s, i) => s + i.subtotal_jual, 0);
      const ongkir = Number(ongkirRaw) || 0;
      const isLunas = bayarRaw.toUpperCase() === "LUNAS";
      const total_dibayar = isLunas ? total_tagihan : Number(bayarRaw) || 0;
      const sisa_utang = Math.max(0, total_tagihan - total_dibayar);
      const status = sisa_utang === 0 ? "Lunas" : total_dibayar > 0 ? "Cicilan" : "Belum Lunas";

      return {
        valid: true,
        payload: {
          is_gratis: false,
          jenis_transaksi: "penjualan",
          tanggal_jual,
          nama_pembeli: pembeli,
          no_wa: waRaw,
          items: parsedItems,
          ongkir,
          total_harga_asli,
          total_tagihan,
          keuntungan_bersih: total_tagihan - total_harga_asli - ongkir,
          total_dibayar,
          sisa_utang,
          status,
          tanggal_lunas: status === "Lunas" ? tanggal_jual : null,
          riwayat_cicilan:
            total_dibayar > 0
              ? [{ tanggal: tanggal_jual, nominal: total_dibayar, catatan: isLunas ? "Bayar lunas" : "DP" }]
              : [],
        },
      };
    });
    setWaPreview(parsed);
  };

  const handleSaveWA = async () => {
    const validRows = waPreview.filter((r) => r.valid);
    if (validRows.length === 0) return;
    try {
      for (const row of validRows) await saveSaleTransaction(row.payload);
      setWaText("");
      setWaPreview([]);
      setShowAddModal(false);
    } catch (err) {
      alert(err.message);
    }
  };

  // Filter berdasarkan Bulan terlebih dahulu
  const monthSales = useMemo(() => {
    if (!selectedMonth || selectedMonth === "ALL") return sales;
    return sales.filter((s) => s.tanggal_jual && s.tanggal_jual.startsWith(selectedMonth));
  }, [sales, selectedMonth]);

  // Hitung jumlah per status pada bulan aktif untuk opsi dropdown
  const statusCounts = useMemo(() => {
    return {
      all: monthSales.length,
      lunas: monthSales.filter((s) => !s.is_gratis && s.status === "Lunas").length,
      belum_lunas: monthSales.filter((s) => !s.is_gratis && s.status === "Belum Lunas").length,
      cicilan: monthSales.filter((s) => !s.is_gratis && s.status === "Cicilan").length,
      jual: monthSales.filter((s) => !s.is_gratis).length,
      gratis: monthSales.filter((s) => Boolean(s.is_gratis)).length,
    };
  }, [monthSales]);

  // Filter lanjutan berdasarkan menu dropdown status
  const filteredSales = useMemo(() => {
    if (historyFilter === "lunas") return monthSales.filter((s) => !s.is_gratis && s.status === "Lunas");
    if (historyFilter === "belum_lunas") return monthSales.filter((s) => !s.is_gratis && s.status === "Belum Lunas");
    if (historyFilter === "cicilan") return monthSales.filter((s) => !s.is_gratis && s.status === "Cicilan");
    if (historyFilter === "jual") return monthSales.filter((s) => !s.is_gratis);
    if (historyFilter === "gratis") return monthSales.filter((s) => Boolean(s.is_gratis));
    return monthSales;
  }, [monthSales, historyFilter]);

  return (
    <div className="space-y-5 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Penjualan & Penyaluran</h1>
          <p className="text-sm text-slate-500">D'Magnus • Transaksi Penjualan & Barang Keluar</p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openModalWithMode("jual")}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 shadow-sm"
            >
              <Plus size={18} /> Penjualan
            </button>
            <button
              onClick={() => openModalWithMode("gratis")}
              className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 shadow-sm"
            >
              <Gift size={17} /> Barang Keluar
            </button>
          </div>
        )}
      </div>

      {/* Navigasi Halaman Per Bulan (<< Bulan Sebelumnya | Bulan Aktif | Bulan Berikutnya >>) */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={selectedMonth === "ALL" || !prevMonth}
            onClick={() => prevMonth && setSelectedMonth(prevMonth)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition"
          >
            <ChevronLeft size={15} />
            <span>{prevMonth ? formatBulanTahunID(prevMonth) : "Sebelumnya"}</span>
          </button>

          <div className="px-3.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5">
            <Calendar size={14} className="text-emerald-600" />
            <span>
              {selectedMonth === "ALL"
                ? `Semua Bulan (${sales.length})`
                : formatBulanTahunID(selectedMonth)}
            </span>
          </div>

          <button
            type="button"
            disabled={selectedMonth === "ALL" || !nextMonth}
            onClick={() => nextMonth && setSelectedMonth(nextMonth)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition"
          >
            <span>{nextMonth ? formatBulanTahunID(nextMonth) : "Berikutnya"}</span>
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() =>
              setSelectedMonth(
                selectedMonth === "ALL"
                  ? availableMonths[availableMonths.length - 1]
                  : "ALL"
              )
            }
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              selectedMonth === "ALL"
                ? "bg-slate-800 text-white border-slate-800"
                : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
            }`}
          >
            {selectedMonth === "ALL" ? "Kembali Per Bulan" : "Semua Bulan"}
          </button>

          {/* Menu Dropdown Filter Status */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="historyFilterSelect" className="text-xs font-medium text-slate-500 flex items-center gap-1">
              <Filter size={13} /> Status:
            </label>
            <select
              id="historyFilterSelect"
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Semua ({statusCounts.all})</option>
              <option value="lunas">Lunas ({statusCounts.lunas})</option>
              <option value="belum_lunas">Belum Lunas ({statusCounts.belum_lunas})</option>
              <option value="cicilan">Cicilan ({statusCounts.cicilan})</option>
              <option value="jual">Semua Penjualan ({statusCounts.jual})</option>
              <option value="gratis">Barang Keluar ({statusCounts.gratis})</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tabel Riwayat Penjualan & Barang Keluar */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b text-xs">
            <tr>
              <th className="p-3">Tanggal</th>
              <th className="p-3">Pembeli / Penerima & Barang</th>
              {isAdmin && <th className="p-3 text-right">Wajib Setor</th>}
              <th className="p-3 text-right">Tagihan</th>
              {isAdmin && <th className="p-3 text-right">Laba Bersih</th>}
              <th className="p-3 text-center">Status</th>
              {isAdmin && <th className="p-3 text-center">Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {filteredSales.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 7 : 4} className="p-6 text-center text-slate-400">
                  Belum ada data transaksi pada periode & filter ini.
                </td>
              </tr>
            ) : (
              filteredSales.map((s) => {
                const isGratis = Boolean(s.is_gratis);
                return (
                  <tr key={s.id} className={`hover:bg-slate-50 ${isGratis ? "bg-purple-50/20" : ""}`}>
                    <td className="p-3 font-mono text-xs">{s.tanggal_jual}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-800">{s.nama_pembeli}</span>
                        {isGratis && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium inline-flex items-center gap-1">
                            <Gift size={10} /> {s.keterangan_gratis || "Barang Keluar"}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {(s.items || []).map((i) => `${i.kode}×${i.qty}`).join(", ")}
                      </div>
                    </td>
                    {isAdmin && (
                      <td className="p-3 text-right font-medium">
                        {isGratis ? (
                          <span className="text-xs text-slate-400">Rp 0 (Non-Setor)</span>
                        ) : (
                          <span className="text-amber-700">Rp {(s.total_harga_asli || 0).toLocaleString("id-ID")}</span>
                        )}
                      </td>
                    )}
                    <td className="p-3 text-right font-medium">
                      {isGratis ? (
                        <span className="text-xs text-slate-400">Rp 0</span>
                      ) : (
                        <>Rp {(s.total_tagihan || 0).toLocaleString("id-ID")}</>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="p-3 text-right font-medium">
                        {isGratis ? (
                          <span className="text-xs text-slate-400">Rp 0</span>
                        ) : (
                          <span className="text-emerald-700">Rp {(s.keuntungan_bersih || 0).toLocaleString("id-ID")}</span>
                        )}
                      </td>
                    )}
                    <td className="p-3 text-center">
                      {isGratis ? (
                        <span className="text-xs px-2.5 py-1 rounded-full font-medium bg-purple-100 text-purple-800">
                          Barang Keluar
                        </span>
                      ) : (
                        <span
                          className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                            s.status === "Lunas"
                              ? "bg-emerald-100 text-emerald-800"
                              : s.status === "Cicilan"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {s.status}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="p-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => setEditSale({ ...s })}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg border border-blue-200"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            onClick={() => handleDeleteSale(s)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL TAMBAH PENJUALAN / BARANG KELUAR */}
      {isAdmin && showAddModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 border-b pb-3">
              <div className="grid grid-cols-2 gap-2 flex-1 mr-2">
                <button
                  type="button"
                  onClick={() => switchModalMode("jual")}
                  className={`p-2.5 rounded-xl border text-left transition flex items-center gap-2 ${
                    txMode === "jual"
                      ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Banknote size={17} className="text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">Penjualan</div>
                    <div className="text-[11px] opacity-80">Barang berbayar & laba</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => switchModalMode("gratis")}
                  className={`p-2.5 rounded-xl border text-left transition flex items-center gap-2 ${
                    txMode === "gratis"
                      ? "border-purple-600 bg-purple-50 text-purple-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Gift size={17} className="text-purple-600 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">Barang Keluar</div>
                    <div className="text-[11px] opacity-80">Stok gratis / sampel</div>
                  </div>
                </button>
              </div>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X size={18} />
              </button>
            </div>

            {txMode === "jual" && (
              <div className="flex bg-slate-100 p-1 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setTab("manual")}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
                    tab === "manual" ? "bg-white text-slate-800 shadow-sm" : "text-slate-600"
                  }`}
                >
                  <ShoppingCart size={14} /> Input Manual
                </button>
                <button
                  type="button"
                  onClick={() => setTab("wa")}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
                    tab === "wa" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600"
                  }`}
                >
                  <MessageSquare size={14} /> Import WA
                </button>
              </div>
            )}

            {txMode === "gratis" || tab === "manual" ? (
              <form onSubmit={handleManualSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-slate-500">Tanggal</label>
                    <input
                      type="date"
                      value={form.tanggal_jual}
                      onChange={(e) => setForm({ ...form, tanggal_jual: e.target.value })}
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500">
                      {txMode === "gratis" ? "Nama Penerima / Acara" : "Nama Pembeli"}
                    </label>
                    <input
                      type="text"
                      placeholder={txMode === "gratis" ? "Mis: Pak Budi / Tester Warung" : "Pak Budi"}
                      value={form.nama_pembeli}
                      onChange={(e) => setForm({ ...form, nama_pembeli: e.target.value })}
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                      required
                    />
                  </div>
                  {txMode === "gratis" ? (
                    <div>
                      <label className="text-xs text-slate-500">Keterangan Barang Keluar</label>
                      <input
                        type="text"
                        placeholder="Sampel / Bagi Gratis / Bonus"
                        value={form.keterangan_gratis}
                        onChange={(e) => setForm({ ...form, keterangan_gratis: e.target.value })}
                        className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                        required
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs text-slate-500">No. WA</label>
                      <input
                        type="text"
                        placeholder="0812xxxx"
                        value={form.no_wa}
                        onChange={(e) => setForm({ ...form, no_wa: e.target.value })}
                        className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-semibold text-slate-700">
                      {txMode === "gratis"
                        ? `Daftar Barang Gratis (${freeProducts.length} produk tersedia)`
                        : `Daftar Barang Berbayar (${paidProducts.length} produk tersedia)`}
                    </label>
                    <button
                      type="button"
                      onClick={() => setItems([...items, { product_id: "", qty: 1, harga_jual: "" }])}
                      className={`text-xs font-medium flex items-center gap-1 ${
                        txMode === "gratis" ? "text-purple-700" : "text-emerald-700"
                      }`}
                    >
                      <Plus size={14} /> Tambah Item
                    </button>
                  </div>

                  {availableModalProducts.length === 0 && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                      {txMode === "gratis"
                        ? "Belum ada produk Stok Gratis / Bonus dengan sisa stok > 0 di menu Stok."
                        : "Belum ada produk berbayar dengan sisa stok > 0 di menu Stok."}
                    </p>
                  )}

                  {items.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50 p-2 rounded-lg border">
                      <select
                        value={it.product_id}
                        onChange={(e) => {
                          const n = [...items];
                          n[idx].product_id = e.target.value;
                          setItems(n);
                        }}
                        className={`${
                          txMode === "gratis" ? "sm:col-span-8" : "sm:col-span-5"
                        } border rounded-lg px-2 py-1.5 text-sm bg-white`}
                        required
                      >
                        <option value="">
                          {txMode === "gratis" ? "-- Pilih Barang Gratis --" : "-- Pilih Produk Berbayar --"}
                        </option>
                        {availableModalProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.kode} - {p.nama} (Stok: {p.stok_saat_ini} {p.satuan})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={it.qty}
                        onChange={(e) => {
                          const n = [...items];
                          n[idx].qty = e.target.value;
                          setItems(n);
                        }}
                        className={`${
                          txMode === "gratis" ? "sm:col-span-3" : "sm:col-span-2"
                        } border rounded-lg px-2 py-1.5 text-sm bg-white`}
                        required
                      />
                      {txMode === "jual" && (
                        <input
                          type="number"
                          placeholder="Harga Jual"
                          value={it.harga_jual}
                          onChange={(e) => {
                            const n = [...items];
                            n[idx].harga_jual = e.target.value;
                            setItems(n);
                          }}
                          className="sm:col-span-4 border rounded-lg px-2 py-1.5 text-sm bg-white"
                          required
                        />
                      )}
                      <div className="sm:col-span-1 flex justify-end items-center">
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setItems(items.filter((_, i) => i !== idx))}
                            className="text-rose-500 p-1"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {txMode === "jual" ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t">
                      <div>
                        <label className="text-xs text-slate-500">Ongkir (Rp)</label>
                        <input
                          type="number"
                          placeholder="0"
                          value={form.ongkir}
                          onChange={(e) => setForm({ ...form, ongkir: e.target.value })}
                          className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                        />
                      </div>
                      <div className="flex items-center mt-4">
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.lunas_langsung}
                            onChange={(e) => setForm({ ...form, lunas_langsung: e.target.checked })}
                          />{" "}
                          Lunas Langsung
                        </label>
                      </div>
                      {!form.lunas_langsung && (
                        <div>
                          <label className="text-xs text-slate-500">DP / Bayar Awal</label>
                          <input
                            type="number"
                            placeholder="0"
                            value={form.bayar_awal}
                            onChange={(e) => setForm({ ...form, bayar_awal: e.target.value })}
                            className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                          />
                        </div>
                      )}
                    </div>

                    <div className="bg-slate-50 p-3 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500">Tagihan</span>
                        <p className="font-bold">Rp {totalTagihan.toLocaleString("id-ID")}</p>
                      </div>
                      <div>
                        <span className="text-slate-500">Wajib Setor</span>
                        <p className="font-bold text-amber-700">Rp {totalAsli.toLocaleString("id-ID")}</p>
                      </div>
                      <div>
                        <span className="text-slate-500">Ongkir</span>
                        <p className="font-bold">Rp {ongkirNum.toLocaleString("id-ID")}</p>
                      </div>
                      <div>
                        <span className="text-slate-500">Laba Bersih</span>
                        <p className="font-bold text-emerald-700">Rp {keuntunganBersih.toLocaleString("id-ID")}</p>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="bg-purple-50 border border-purple-200 p-3 rounded-xl text-xs text-purple-900 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <Gift size={14} /> Ringkasan Barang Keluar
                    </div>
                    <p>
                      Total fisik keluar:{" "}
                      <strong>{detailItems.reduce((sum, i) => sum + i.qty, 0)} unit/slop</strong> • Tagihan:{" "}
                      <strong>Rp 0</strong> • Wajib Setor: <strong>Rp 0</strong> • Piutang: <strong>Rp 0</strong>
                    </p>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t">
                  <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">
                    Batal
                  </button>
                  <button
                    type="submit"
                    className={`px-5 py-2 text-sm text-white rounded-lg font-medium ${
                      txMode === "gratis"
                        ? "bg-purple-600 hover:bg-purple-700"
                        : "bg-emerald-600 hover:bg-emerald-700"
                    }`}
                  >
                    {txMode === "gratis" ? "Simpan Barang Keluar" : "Simpan Transaksi"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="text-xs bg-emerald-50 border border-emerald-200 p-3 rounded-lg text-emerald-900">
                  <code>TANGGAL | PEMBELI | KODE:QTY:HARGA, KODE2:QTY2:HARGA2 | ONGKIR | LUNAS/DP | NO_WA</code>
                </div>
                <textarea
                  rows="4"
                  placeholder="Tempel teks WA..."
                  value={waText}
                  onChange={(e) => setWaText(e.target.value)}
                  className="w-full border rounded-lg p-3 text-sm font-mono"
                />
                <div className="flex gap-2">
                  <button type="button" onClick={handleParseWA} className="bg-slate-800 text-white px-4 py-2 rounded-lg text-xs font-medium">
                    Pratinjau
                  </button>
                  {waPreview.some((r) => r.valid) && (
                    <button
                      type="button"
                      onClick={handleSaveWA}
                      className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1"
                    >
                      <CheckCircle2 size={14} /> Simpan Semua
                    </button>
                  )}
                </div>
                {waPreview.map((row, idx) => (
                  <div
                    key={idx}
                    className={`p-2 rounded-lg text-xs border ${
                      row.valid ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200 text-rose-700"
                    }`}
                  >
                    {row.valid
                      ? `${row.payload.tanggal_jual} — ${row.payload.nama_pembeli} (Rp ${row.payload.total_tagihan.toLocaleString("id-ID")})`
                      : row.error}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL EDIT TRANSAKSI */}
      {isAdmin && editSale && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleUpdateSale} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800">
                {editSale.is_gratis ? "Edit Barang Keluar" : "Edit Transaksi"}
              </h2>
              <button type="button" onClick={() => setEditSale(null)} className="text-slate-400">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-500">Tanggal</label>
                <input
                  type="date"
                  value={editSale.tanggal_jual}
                  onChange={(e) => setEditSale({ ...editSale, tanggal_jual: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  required
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">
                  {editSale.is_gratis ? "Nama Penerima / Acara" : "Pembeli"}
                </label>
                <input
                  type="text"
                  value={editSale.nama_pembeli}
                  onChange={(e) => setEditSale({ ...editSale, nama_pembeli: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  required
                />
              </div>
              {editSale.is_gratis ? (
                <div>
                  <label className="text-xs text-slate-500">Keterangan Barang Keluar</label>
                  <input
                    type="text"
                    value={editSale.keterangan_gratis || ""}
                    onChange={(e) => setEditSale({ ...editSale, keterangan_gratis: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="text-xs text-slate-500">No. WA</label>
                    <input
                      type="text"
                      value={editSale.no_wa || ""}
                      onChange={(e) => setEditSale({ ...editSale, no_wa: e.target.value })}
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500">Ongkir (Rp)</label>
                    <input
                      type="number"
                      value={editSale.ongkir}
                      onChange={(e) => setEditSale({ ...editSale, ongkir: e.target.value })}
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                    />
                  </div>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditSale(null)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg font-medium">
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}