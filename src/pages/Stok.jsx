import React, { useState, useEffect, useMemo } from "react";
import { useOutletContext } from "react-router-dom";
import { db } from "../firebase";
import {
  collection,
  onSnapshot,
  addDoc,
  doc,
  updateDoc,
  setDoc,
  runTransaction,
  serverTimestamp,
  query,
  orderBy,
  where,
  getDocs,
  writeBatch,
} from "firebase/firestore";
import {
  Plus,
  PackagePlus,
  Calendar,
  Pencil,
  Trash2,
  X,
  Gift,
  Banknote,
  Filter,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

const DEFAULT_KATEGORI = ["Rokok", "Konektor", "Spoit", "Lainnya"];

const NAMA_BULAN_ID = [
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

// Preset gambar produk lokal di folder public/images/
const PRESET_IMAGES = [
  { label: "Otomatis dari Nama Produk", value: "" },
  { label: "Rokok Altus White (/images/altus-white.jpg)", value: "/images/altus-white.jpg" },
  { label: "Rokok Fortan Gold (/images/fortan-gold.jpg)", value: "/images/fortan-gold.jpg" },
  { label: "Rokok Tani Madjoe (/images/tani-madjoe.jpg)", value: "/images/tani-madjoe.jpg" },
  { label: "Spuit / Spoit (/images/spuit.jpg)", value: "/images/spuit.jpg" },
  { label: "Konektor Kayu (/images/konektor-kayu.jpg)", value: "/images/konektor-kayu.jpg" },
  { label: "Konektor Tanduk (/images/konektor-tanduk.png)", value: "/images/konektor-tanduk.png" },
];

const getProductImageUrl = (product) => {
  if (!product) return null;
  if (product.image_url && product.image_url.trim()) {
    return product.image_url.trim();
  }
  const text = `${product.nama || ""} ${product.kode || ""} ${product.kategori || ""}`.toLowerCase();

  if (text.includes("altus")) return "/images/altus-white.jpg";
  if (text.includes("fortan")) return "/images/fortan-gold.jpg";
  if (text.includes("tani") || text.includes("madjoe")) return "/images/tani-madjoe.jpg";
  if (text.includes("spuit") || text.includes("spoit")) return "/images/spuit.jpg";
  if (text.includes("konektor") && text.includes("kayu")) return "/images/konektor-kayu.jpg";
  if (text.includes("konektor") && text.includes("tanduk")) return "/images/konektor-tanduk.png";

  return null;
};

const todayStr = () => new Date().toISOString().split("T")[0];

const formatTanggalID = (dateStr) => {
  if (!dateStr || typeof dateStr !== "string") return dateStr || "Tanpa Tanggal";
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  const [year, month, day] = parts;
  const monthIdx = parseInt(month, 10) - 1;
  const dayNum = parseInt(day, 10);
  if (isNaN(monthIdx) || monthIdx < 0 || monthIdx > 11 || isNaN(dayNum)) return dateStr;
  return `${dayNum} ${NAMA_BULAN_ID[monthIdx]} ${year}`;
};

const formatBulanTahunID = (ym) => {
  if (!ym || !ym.includes("-")) return ym || "-";
  const [y, m] = ym.split("-");
  const idx = parseInt(m, 10) - 1;
  return `${NAMA_BULAN_ID[idx] || m} ${y}`;
};

export default function Stok() {
  const { isAdmin } = useOutletContext();
  const [products, setProducts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [categories, setCategories] = useState(DEFAULT_KATEGORI);
  const [loading, setLoading] = useState(true);

  // Navigasi Halaman Per Bulan ("YYYY-MM" atau "ALL")
  const [selectedMonth, setSelectedMonth] = useState("");
  const [monthInitialized, setMonthInitialized] = useState(false);

  // Filter dropdown tanggal spesifik di dalam bulan aktif
  const [selectedTableDate, setSelectedTableDate] = useState(null);
  const [selectedLogDate, setSelectedLogDate] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newProd, setNewProd] = useState({
    kode: "",
    nama: "",
    kategori: "Rokok",
    satuan: "Slop",
    image_url: "",
    is_gratis: false,
    harga_asli: "",
    stok_awal: "",
    tanggal: todayStr(),
    batch_mode: "auto",
    batch_label: "Stok 1",
  });

  const [editProd, setEditProd] = useState(null);
  const [selectedProd, setSelectedProd] = useState(null);
  const [adjForm, setAdjForm] = useState({
    tipe: "masuk",
    is_gratis: false,
    qty: "",
    tanggal: todayStr(),
    batch_mode: "auto",
    batch_label: "Stok 1",
    catatan: "",
  });

  useEffect(() => {
    const qProd = query(collection(db, "products"), orderBy("kode", "asc"));
    const unsubProd = onSnapshot(qProd, (snap) => {
      setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });

    const qLogs = query(collection(db, "stock_logs"), orderBy("tanggal", "desc"));
    const unsubLogs = onSnapshot(qLogs, (snap) => {
      setLogs(snap.docs.slice(0, 300).map((d) => ({ id: d.id, ...d.data() })));
    });

    const unsubCat = onSnapshot(doc(db, "settings", "categories"), (snap) => {
      if (snap.exists() && Array.isArray(snap.data().list)) {
        setCategories(Array.from(new Set([...DEFAULT_KATEGORI, ...snap.data().list])));
      }
    });

    return () => {
      unsubProd();
      unsubLogs();
      unsubCat();
    };
  }, []);

  // Riwayat aktif (hanya untuk produk yang masih ada)
  const activeLogs = useMemo(() => {
    const activeIds = new Set(products.map((p) => p.id));
    return logs.filter((log) => activeIds.has(log.product_id));
  }, [logs, products]);

  // Daftar bulan unik terurut kronologis (lama -> baru) untuk navigasi << Bulan >>
  const availableMonths = useMemo(() => {
    const monthSet = new Set();
    monthSet.add(todayStr().slice(0, 7));
    activeLogs.forEach((l) => {
      if (l.tanggal && l.tanggal.length >= 7) {
        monthSet.add(l.tanggal.slice(0, 7));
      }
    });
    return Array.from(monthSet).sort((a, b) => a.localeCompare(b));
  }, [activeLogs]);

  useEffect(() => {
    if (!monthInitialized && availableMonths.length > 0) {
      const latestLogMonth = activeLogs.find(
        (l) => l.tanggal && l.tanggal.length >= 7
      )?.tanggal.slice(0, 7);
      setSelectedMonth(latestLogMonth || availableMonths[availableMonths.length - 1]);
      setMonthInitialized(true);
    }
  }, [availableMonths, activeLogs, monthInitialized]);

  const currentMonthIdx = availableMonths.indexOf(selectedMonth);
  const prevMonth = currentMonthIdx > 0 ? availableMonths[currentMonthIdx - 1] : null;
  const nextMonth =
    currentMonthIdx >= 0 && currentMonthIdx < availableMonths.length - 1
      ? availableMonths[currentMonthIdx + 1]
      : null;

  // Filter log berdasarkan bulan aktif
  const monthLogs = useMemo(() => {
    if (!selectedMonth || selectedMonth === "ALL") return activeLogs;
    return activeLogs.filter((l) => l.tanggal && l.tanggal.startsWith(selectedMonth));
  }, [activeLogs, selectedMonth]);

  // Daftar gelombang stok masuk yang sudah ada untuk produk tertentu
  const selectedProdBatches = useMemo(() => {
    if (!selectedProd) return [];
    const prodMasukLogs = logs
      .filter((l) => l.product_id === selectedProd.id && l.tipe === "masuk")
      .sort((a, b) => (a.tanggal || "").localeCompare(b.tanggal || ""));

    const map = new Map();
    prodMasukLogs.forEach((l) => {
      const label = (l.batch_label || "Stok 1").trim();
      const tgl = l.tanggal || "";
      const key = `${label}__${tgl}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          batch_label: label,
          tanggal: tgl,
          totalQty: Number(l.qty) || 0,
          is_gratis: Boolean(l.is_gratis || (l.harga_asli_snapshot ?? 1) === 0),
        });
      } else {
        const existing = map.get(key);
        existing.totalQty += Number(l.qty) || 0;
      }
    });

    return Array.from(map.values());
  }, [logs, selectedProd]);

  const globalBatches = useMemo(() => {
    const masukLogs = logs
      .filter((l) => l.tipe === "masuk")
      .sort((a, b) => (a.tanggal || "").localeCompare(b.tanggal || ""));
    const map = new Map();
    masukLogs.forEach((l) => {
      const label = (l.batch_label || "Stok 1").trim();
      const tgl = l.tanggal || "";
      const key = `${label}__${tgl}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          batch_label: label,
          tanggal: tgl,
        });
      }
    });
    return Array.from(map.values());
  }, [logs]);

  const nextBatchNumberForSelected = useMemo(() => {
    if (selectedProdBatches.length === 0) return 1;
    let maxNum = 0;
    selectedProdBatches.forEach((b) => {
      const match = b.batch_label.match(/(\d+)/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
    return maxNum > 0 ? maxNum + 1 : selectedProdBatches.length + 1;
  }, [selectedProdBatches]);

  const handleAddCategory = async (targetForm = "new") => {
    const input = window.prompt("Masukkan nama kategori baru:");
    if (!input || !input.trim()) return;
    const trimmed = input.trim();

    const updated = Array.from(new Set([...categories, trimmed]));
    setCategories(updated);
    await setDoc(doc(db, "settings", "categories"), { list: updated }, { merge: true });

    if (targetForm === "new") setNewProd((prev) => ({ ...prev, kategori: trimmed }));
    else if (targetForm === "edit" && editProd) setEditProd((prev) => ({ ...prev, kategori: trimmed }));
  };

  const openAddModal = () => {
    const defaultDate = todayStr();
    setNewProd({
      kode: "",
      nama: "",
      kategori: "Rokok",
      satuan: "Slop",
      image_url: "",
      is_gratis: false,
      harga_asli: "",
      stok_awal: "",
      tanggal: defaultDate,
      batch_mode: "auto",
      batch_label: "Stok 1",
    });
    setShowAddModal(true);
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    const isGratis = Boolean(newProd.is_gratis);
    const harga = isGratis ? 0 : Number(newProd.harga_asli) || 0;
    const stokAwal = Number(newProd.stok_awal) || 0;
    const finalBatchLabel = newProd.batch_label.trim() || "Stok 1";
    const tglFormatted = formatTanggalID(newProd.tanggal);

    const docRef = await addDoc(collection(db, "products"), {
      kode: newProd.kode.trim().toUpperCase(),
      nama: newProd.nama.trim(),
      kategori: newProd.kategori,
      satuan: newProd.satuan.trim(),
      image_url: (newProd.image_url || "").trim(),
      is_gratis: isGratis,
      harga_asli: harga,
      stok_saat_ini: stokAwal,
      updated_at: serverTimestamp(),
    });

    if (stokAwal > 0) {
      await addDoc(collection(db, "stock_logs"), {
        product_id: docRef.id,
        kode: newProd.kode.trim().toUpperCase(),
        nama: newProd.nama.trim(),
        tipe: "masuk",
        is_gratis: isGratis,
        qty: stokAwal,
        harga_asli_snapshot: harga,
        tanggal: newProd.tanggal,
        batch_label: finalBatchLabel,
        catatan: isGratis
          ? `Stok awal produk baru (Gratis / Bonus) • ${finalBatchLabel} (${tglFormatted})`
          : `Stok awal produk baru • ${finalBatchLabel} (${tglFormatted})`,
        created_at: serverTimestamp(),
      });
    }

    setShowAddModal(false);
  };

  const handleUpdateProduct = async (e) => {
    e.preventDefault();
    if (!editProd) return;
    const isGratis = Boolean(editProd.is_gratis);
    const harga = isGratis ? 0 : Number(editProd.harga_asli) || 0;

    await updateDoc(doc(db, "products", editProd.id), {
      kode: editProd.kode.trim().toUpperCase(),
      nama: editProd.nama.trim(),
      kategori: editProd.kategori,
      satuan: editProd.satuan.trim(),
      image_url: (editProd.image_url || "").trim(),
      is_gratis: isGratis,
      harga_asli: harga,
      updated_at: serverTimestamp(),
    });
    setEditProd(null);
  };

  const handleDeleteProduct = async (prod) => {
    if (!window.confirm(`Hapus produk "${prod.kode} - ${prod.nama}" beserta riwayat stoknya?`)) return;
    const batch = writeBatch(db);
    batch.delete(doc(db, "products", prod.id));
    const snap = await getDocs(query(collection(db, "stock_logs"), where("product_id", "==", prod.id)));
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  };

  const openAdjustModal = (prod) => {
    const prodIsGratis = Boolean(prod.is_gratis || (prod.harga_asli || 0) === 0);
    const prodMasukLogs = logs.filter((l) => l.product_id === prod.id && l.tipe === "masuk");

    let maxNum = 0;
    const uniqueKeys = new Set();
    prodMasukLogs.forEach((l) => {
      const label = (l.batch_label || "Stok 1").trim();
      uniqueKeys.add(`${label}__${l.tanggal || ""}`);
      const match = label.match(/(\d+)/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
    const nextNum = maxNum > 0 ? maxNum + 1 : uniqueKeys.size + 1;

    setSelectedProd(prod);
    setAdjForm({
      tipe: prodIsGratis ? "masuk_gratis" : "masuk",
      is_gratis: prodIsGratis,
      qty: "",
      tanggal: todayStr(),
      batch_mode: "new_batch",
      batch_label: `Stok ${nextNum}`,
      catatan: "",
    });
  };

  const handleAdjustStock = async (e) => {
    e.preventDefault();
    if (!selectedProd) return;
    const qtyNum = Number(adjForm.qty);
    if (qtyNum <= 0) return alert("Jumlah harus lebih dari 0");

    const isMasuk = adjForm.tipe === "masuk" || adjForm.tipe === "masuk_gratis";
    const isGratisLog =
      adjForm.tipe === "masuk_gratis" ||
      Boolean(selectedProd.is_gratis || (selectedProd.harga_asli || 0) === 0);

    const delta = isMasuk ? qtyNum : -qtyNum;
    const storedTipe = adjForm.tipe === "masuk_gratis" ? "masuk" : adjForm.tipe;
    const finalBatchLabel = adjForm.batch_label.trim() || "Stok 1";
    const tglFormatted = formatTanggalID(adjForm.tanggal);
    const prodRef = doc(db, "products", selectedProd.id);

    try {
      await runTransaction(db, async (transaction) => {
        const prodDoc = await transaction.get(prodRef);
        if (!prodDoc.exists()) throw new Error("Produk tidak ditemukan");
        const newStok = (prodDoc.data().stok_saat_ini || 0) + delta;
        if (newStok < 0) throw new Error("Stok tidak mencukupi untuk dikurangi");

        transaction.update(prodRef, { stok_saat_ini: newStok, updated_at: serverTimestamp() });
        transaction.set(doc(collection(db, "stock_logs")), {
          product_id: selectedProd.id,
          kode: selectedProd.kode,
          nama: selectedProd.nama,
          tipe: storedTipe,
          is_gratis: isGratisLog,
          qty: qtyNum,
          harga_asli_snapshot: isGratisLog ? 0 : selectedProd.harga_asli || 0,
          tanggal: adjForm.tanggal,
          batch_label: finalBatchLabel,
          catatan:
            adjForm.catatan.trim() ||
            (adjForm.tipe === "masuk_gratis"
              ? `Stok masuk gratis / bonus (${finalBatchLabel} • ${tglFormatted})`
              : `${finalBatchLabel} • Tgl ${tglFormatted}`),
          created_at: serverTimestamp(),
        });
      });

      setSelectedProd(null);
    } catch (err) {
      alert(err.message);
    }
  };

  // Daftar tanggal unik pada bulan aktif (urut lama -> baru)
  const availableLogDates = useMemo(() => {
    const countMap = new Map();
    monthLogs.forEach((log) => {
      const tgl = log.tanggal || "Tanpa Tanggal";
      countMap.set(tgl, (countMap.get(tgl) || 0) + 1);
    });
    return Array.from(countMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([tanggal, count]) => ({
        tanggal,
        label: `${formatTanggalID(tanggal)} (${count} aktivitas)`,
      }));
  }, [monthLogs]);

  const latestLogDate = useMemo(() => {
    if (availableLogDates.length === 0) return "all";
    return availableLogDates[availableLogDates.length - 1].tanggal;
  }, [availableLogDates]);

  // Saat berpindah bulan, reset filter tanggal ke tanggal terbaru bulan tsb (atau "all")
  useEffect(() => {
    if (availableLogDates.length === 0) {
      setSelectedTableDate("all");
      setSelectedLogDate("all");
      return;
    }
    setSelectedTableDate(latestLogDate);
    setSelectedLogDate(latestLogDate);
  }, [selectedMonth, latestLogDate, availableLogDates.length]);

  const effectiveTableDate = selectedTableDate || "all";
  const effectiveLogDate = selectedLogDate || "all";

  // Data produk untuk Tabel Daftar Stok berdasarkan bulan & tanggal yang dipilih
  const displayedProducts = useMemo(() => {
    if (effectiveTableDate === "all") {
      if (!selectedMonth || selectedMonth === "ALL") {
        return products.map((p) => {
          const prodMasukLogs = activeLogs.filter(
            (l) => l.product_id === p.id && l.tipe === "masuk"
          );
          const latestMasuk = prodMasukLogs[0] || null;
          return {
            ...p,
            resolvedImage: getProductImageUrl(p),
            latestMasuk,
            dateStats: null,
          };
        });
      }

      // Semua tanggal dalam bulan tertentu
      const statsByProdId = new Map();
      monthLogs.forEach((l) => {
        if (!statsByProdId.has(l.product_id)) {
          statsByProdId.set(l.product_id, {
            masukQty: 0,
            keluarQty: 0,
            batchLabels: new Set(),
          });
        }
        const stat = statsByProdId.get(l.product_id);
        if (l.tipe === "masuk") stat.masukQty += Number(l.qty) || 0;
        else stat.keluarQty += Number(l.qty) || 0;
        if (l.batch_label) stat.batchLabels.add(l.batch_label);
      });

      return products
        .filter((p) => statsByProdId.has(p.id))
        .map((p) => {
          const stat = statsByProdId.get(p.id);
          return {
            ...p,
            resolvedImage: getProductImageUrl(p),
            latestMasuk: null,
            dateStats: {
              masukQty: stat.masukQty,
              keluarQty: stat.keluarQty,
              batchText: Array.from(stat.batchLabels).join(", "),
            },
          };
        });
    }

    const logsOnDate = monthLogs.filter(
      (l) => (l.tanggal || "Tanpa Tanggal") === effectiveTableDate
    );
    const statsByProdId = new Map();

    logsOnDate.forEach((l) => {
      if (!statsByProdId.has(l.product_id)) {
        statsByProdId.set(l.product_id, {
          masukQty: 0,
          keluarQty: 0,
          batchLabels: new Set(),
        });
      }
      const stat = statsByProdId.get(l.product_id);
      if (l.tipe === "masuk") {
        stat.masukQty += Number(l.qty) || 0;
      } else {
        stat.keluarQty += Number(l.qty) || 0;
      }
      if (l.batch_label) stat.batchLabels.add(l.batch_label);
    });

    return products
      .filter((p) => statsByProdId.has(p.id))
      .map((p) => {
        const stat = statsByProdId.get(p.id);
        return {
          ...p,
          resolvedImage: getProductImageUrl(p),
          latestMasuk: null,
          dateStats: {
            masukQty: stat.masukQty,
            keluarQty: stat.keluarQty,
            batchText: Array.from(stat.batchLabels).join(", "),
          },
        };
      });
  }, [products, activeLogs, monthLogs, selectedMonth, effectiveTableDate]);

  const groupedLogs = useMemo(() => {
    const filtered =
      effectiveLogDate === "all"
        ? monthLogs
        : monthLogs.filter((log) => (log.tanggal || "Tanpa Tanggal") === effectiveLogDate);

    const sortedFiltered = [...filtered].sort((a, b) =>
      (a.tanggal || "").localeCompare(b.tanggal || "")
    );

    return sortedFiltered.reduce((acc, log) => {
      const tgl = log.tanggal || "Tanpa Tanggal";
      if (!acc[tgl]) acc[tgl] = [];
      acc[tgl].push(log);
      return acc;
    }, {});
  }, [monthLogs, effectiveLogDate]);

  const totalNilaiStok = useMemo(() => {
    if (effectiveTableDate === "all" && (!selectedMonth || selectedMonth === "ALL")) {
      return products.reduce((acc, p) => {
        if (p.is_gratis) return acc;
        return acc + (p.stok_saat_ini || 0) * (p.harga_asli || 0);
      }, 0);
    }

    return displayedProducts.reduce((acc, p) => {
      if (p.is_gratis) return acc;
      const qtyOnPeriod = p.dateStats ? p.dateStats.masukQty : 0;
      return acc + qtyOnPeriod * (p.harga_asli || 0);
    }, 0);
  }, [products, displayedProducts, selectedMonth, effectiveTableDate]);

  const isAllMasterMode = effectiveTableDate === "all" && (!selectedMonth || selectedMonth === "ALL");

  return (
    <div className="space-y-5 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Stok Barang — D'Magnus</h1>
          <p className="text-sm text-slate-500">Karangdaleman • Master Produk & Riwayat Stok</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-xl">
            <p className="text-[11px] text-emerald-700">
              {isAllMasterMode
                ? "Nilai Sisa Stok (Harga Asli)"
                : effectiveTableDate === "all"
                ? `Nilai Stok Masuk (${formatBulanTahunID(selectedMonth)})`
                : `Nilai Stok Masuk (${formatTanggalID(effectiveTableDate)})`}
            </p>
            <p className="text-base font-bold text-emerald-900">Rp {totalNilaiStok.toLocaleString("id-ID")}</p>
          </div>
          {isAdmin && (
            <button
              onClick={openAddModal}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 shadow-sm"
            >
              <Plus size={18} /> Tambah Produk
            </button>
          )}
        </div>
      </div>

      {/* Navigasi Halaman Per Bulan + Filter Dropdown Tanggal */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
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
                ? `Semua Bulan (${products.length} Produk)`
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
            {selectedMonth === "ALL" ? "Per Bulan" : "Semua Bulan"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="filterTableDate" className="text-xs text-slate-500 flex items-center gap-1 shrink-0">
            <Filter size={13} /> Tanggal:
          </label>
          <select
            id="filterTableDate"
            value={effectiveTableDate}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedTableDate(val);
              setSelectedLogDate(val);
            }}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 focus:outline-none focus:border-emerald-500"
          >
            <option value="all">
              {selectedMonth === "ALL"
                ? "Semua Tanggal (Master Stok)"
                : `Semua Tanggal (${formatBulanTahunID(selectedMonth)})`}
            </option>
            {availableLogDates.map((d) => (
              <option key={d.tanggal} value={d.tanggal}>
                {d.label}
                {d.tanggal === latestLogDate ? " — Terbaru" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabel Daftar Stok */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b">
            <tr>
              <th className="p-3">Kode</th>
              <th className="p-3">Produk, Kategori & Jenis</th>
              <th className="p-3 text-right">Harga Asli</th>
              <th className="p-3 text-center">
                {isAllMasterMode ? "Sisa Stok" : "Pergerakan & Sisa"}
              </th>
              <th className="p-3 text-right">
                {isAllMasterMode ? "Nilai Stok" : "Nilai Masuk"}
              </th>
              {isAdmin && <th className="p-3 text-center">Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr><td colSpan={isAdmin ? 6 : 5} className="p-4 text-center text-slate-400">Memuat data...</td></tr>
            ) : displayedProducts.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 6 : 5} className="p-4 text-center text-slate-400">
                  {isAllMasterMode
                    ? "Belum ada produk."
                    : `Tidak ada aktivitas stok pada periode ini.`}
                </td>
              </tr>
            ) : (
              displayedProducts.map((p) => {
                const isGratis = Boolean(p.is_gratis || (p.harga_asli || 0) === 0);
                const nilaiTampil = isAllMasterMode
                  ? (p.stok_saat_ini || 0) * (p.harga_asli || 0)
                  : (p.dateStats?.masukQty || 0) * (p.harga_asli || 0);

                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-semibold text-slate-700">{p.kode}</td>
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        {p.resolvedImage ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewImage({
                                url: p.resolvedImage,
                                nama: `${p.kode} - ${p.nama}`,
                              })
                            }
                            title="Klik untuk memperbesar gambar"
                            className="w-11 h-11 rounded-lg border border-slate-200 overflow-hidden bg-slate-100 shrink-0 hover:ring-2 hover:ring-emerald-500 transition"
                          >
                            <img
                              src={p.resolvedImage}
                              alt={p.nama}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          </button>
                        ) : (
                          <div className="w-11 h-11 rounded-lg border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-slate-300 shrink-0">
                            <ImageIcon size={16} />
                          </div>
                        )}

                        <div>
                          <div className="font-medium text-slate-800">{p.nama}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              {p.kategori}
                            </span>
                            {isGratis ? (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium inline-flex items-center gap-1">
                                <Gift size={11} /> Gratis / Bonus
                              </span>
                            ) : (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">
                                Reguler
                              </span>
                            )}
                            {isAllMasterMode && p.latestMasuk && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium">
                                {p.latestMasuk.batch_label || "Stok 1"} • {formatTanggalID(p.latestMasuk.tanggal)}
                              </span>
                            )}
                            {!isAllMasterMode && p.dateStats?.batchText && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium">
                                {p.dateStats.batchText}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-right">
                      {isGratis ? (
                        <span className="text-xs font-medium text-purple-700">Rp 0 (Non-Setor)</span>
                      ) : (
                        <>Rp {(p.harga_asli || 0).toLocaleString("id-ID")}</>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      {!isAllMasterMode && p.dateStats && (
                        <div className="flex items-center justify-center gap-1 mb-1">
                          {p.dateStats.masukQty > 0 && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              +{p.dateStats.masukQty} Masuk
                            </span>
                          )}
                          {p.dateStats.keluarQty > 0 && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                              -{p.dateStats.keluarQty} Keluar
                            </span>
                          )}
                        </div>
                      )}
                      <div className="font-bold">
                        {!isAllMasterMode && (
                          <span className="font-normal text-xs text-slate-500 mr-1">Sisa:</span>
                        )}
                        {p.stok_saat_ini}{" "}
                        <span className="font-normal text-xs text-slate-500">{p.satuan}</span>
                      </div>
                    </td>
                    <td className="p-3 text-right font-medium">
                      {isGratis ? (
                        <span className="text-xs text-slate-400">Rp 0 (Stok Fisik)</span>
                      ) : (
                        <span className="text-emerald-700">
                          Rp {nilaiTampil.toLocaleString("id-ID")}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="p-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => openAdjustModal(p)}
                            className="text-xs bg-slate-800 text-white px-2.5 py-1.5 rounded-lg hover:bg-slate-700 inline-flex items-center gap-1"
                          >
                            <PackagePlus size={14} /> Stok
                          </button>
                          <button
                            onClick={() =>
                              setEditProd({
                                ...p,
                                image_url: p.image_url || "",
                                is_gratis: Boolean(p.is_gratis || (p.harga_asli || 0) === 0),
                              })
                            }
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg border border-blue-200"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p)}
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

      {/* Riwayat Stok */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <h3 className="font-semibold text-slate-800 flex items-center gap-2 text-sm">
            <Calendar size={16} className="text-slate-500" /> Riwayat Stok{" "}
            {selectedMonth !== "ALL" ? `(${formatBulanTahunID(selectedMonth)})` : ""}
          </h3>

          {availableLogDates.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="filterLogDate" className="text-xs text-slate-500 shrink-0">
                Tanggal Stok:
              </label>
              <select
                id="filterLogDate"
                value={effectiveLogDate}
                onChange={(e) => setSelectedLogDate(e.target.value)}
                className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 focus:outline-none focus:border-emerald-500"
              >
                <option value="all">
                  Semua Tanggal ({monthLogs.length} aktivitas)
                </option>
                {availableLogDates.map((d) => (
                  <option key={d.tanggal} value={d.tanggal}>
                    {d.label}
                    {d.tanggal === latestLogDate ? " — Terbaru" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {Object.keys(groupedLogs).length === 0 ? (
          <p className="text-sm text-slate-400">Belum ada riwayat stok pada periode ini.</p>
        ) : (
          Object.entries(groupedLogs).map(([tanggal, items]) => (
            <div key={tanggal} className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  {formatTanggalID(tanggal)}
                </span>
                <span className="text-xs text-slate-500">{items.length} aktivitas</span>
              </div>
              <div className="divide-y text-sm px-3">
                {items.map((log) => {
                  const logGratis = Boolean(log.is_gratis || (log.harga_asli_snapshot ?? 1) === 0);
                  return (
                    <div key={log.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-800">{log.kode} - {log.nama}</span>
                          {log.batch_label && (
                            <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-medium">
                              {log.batch_label} {log.tanggal ? `(${formatTanggalID(log.tanggal)})` : ""}
                            </span>
                          )}
                          {logGratis ? (
                            <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded font-medium inline-flex items-center gap-0.5">
                              <Gift size={10} /> Gratis / Bonus
                            </span>
                          ) : (
                            <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-medium">
                              Reguler
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">{log.catatan}</p>
                      </div>
                      <span
                        className={`font-semibold text-xs px-2.5 py-1 rounded-full shrink-0 ${
                          log.tipe === "masuk"
                            ? logGratis
                              ? "bg-purple-100 text-purple-800"
                              : "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {log.tipe === "masuk" ? `+${log.qty}` : `-${log.qty}`} ({log.tipe})
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* MODAL PRATINJAU GAMBAR PRODUK */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-sm text-slate-800">{previewImage.nama}</h3>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>
            <div className="bg-slate-100 rounded-xl overflow-hidden flex items-center justify-center max-h-[65vh]">
              <img
                src={previewImage.url}
                alt={previewImage.nama}
                className="max-h-[60vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH PRODUK BARU */}
      {isAdmin && showAddModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleAddProduct} className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="font-bold text-slate-800">Tambah Produk Baru</h2>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1.5">Jenis Pencatatan Stok</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewProd({ ...newProd, is_gratis: false, harga_asli: newProd.harga_asli === 0 ? "" : newProd.harga_asli })}
                  className={`p-2.5 rounded-xl border text-left transition flex items-start gap-2 ${
                    !newProd.is_gratis
                      ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Banknote size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                  <div>
                    <div className="text-xs font-bold">Stok Berbayar</div>
                    <div className="text-[11px] opacity-80">Konsinyasi & wajib setor</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setNewProd({ ...newProd, is_gratis: true, harga_asli: 0 })}
                  className={`p-2.5 rounded-xl border text-left transition flex items-start gap-2 ${
                    newProd.is_gratis
                      ? "border-purple-600 bg-purple-50 text-purple-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Gift size={16} className="mt-0.5 shrink-0 text-purple-600" />
                  <div>
                    <div className="text-xs font-bold">Stok Gratis / Bonus</div>
                    <div className="text-[11px] opacity-80">Fisik saja, tanpa setor</div>
                  </div>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-500">Kode Barang</label>
                <input type="text" placeholder="Mis: RK-01" value={newProd.kode} onChange={(e) => setNewProd({ ...newProd, kode: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Nama Barang</label>
                <input type="text" placeholder="Mis: Konektor Kayu" value={newProd.nama} onChange={(e) => setNewProd({ ...newProd, nama: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Kategori</label>
                <div className="flex gap-1.5 mt-1">
                  <select value={newProd.kategori} onChange={(e) => setNewProd({ ...newProd, kategori: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm bg-white">
                    {categories.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                  <button type="button" onClick={() => handleAddCategory("new")} className="px-2.5 bg-slate-100 border rounded-lg"><Plus size={16} /></button>
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500">Satuan</label>
                <input type="text" placeholder="Slop / Pcs" value={newProd.satuan} onChange={(e) => setNewProd({ ...newProd, satuan: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">
                  {newProd.is_gratis ? "Harga Asli (Otomatis Rp 0)" : "Harga Asli (Rp)"}
                </label>
                <input
                  type="number"
                  placeholder="100000"
                  value={newProd.is_gratis ? 0 : newProd.harga_asli}
                  disabled={newProd.is_gratis}
                  onChange={(e) => setNewProd({ ...newProd, harga_asli: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1 disabled:bg-purple-50 disabled:text-purple-700 disabled:border-purple-200"
                  required={!newProd.is_gratis}
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Stok Awal (Opsional)</label>
                <input type="number" min="0" placeholder="Kosongkan jika 0" value={newProd.stok_awal} onChange={(e) => setNewProd({ ...newProd, stok_awal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
              </div>
              <div>
                <label className="text-xs text-slate-500">
                  Tanggal Masuk ({formatTanggalID(newProd.tanggal)})
                </label>
                <input type="date" value={newProd.tanggal} onChange={(e) => setNewProd({ ...newProd, tanggal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Urutan / Gelombang Stok</label>
                <select
                  value={newProd.batch_mode === "custom" ? "__custom__" : `${newProd.batch_label}__${newProd.tanggal}`}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__custom__") {
                      setNewProd({ ...newProd, batch_mode: "custom" });
                    } else if (val === "__new_first__") {
                      setNewProd({ ...newProd, batch_mode: "auto", batch_label: "Stok 1" });
                    } else {
                      const [lbl, tgl] = val.split("__");
                      setNewProd({
                        ...newProd,
                        batch_mode: "auto",
                        batch_label: lbl,
                        tanggal: tgl || newProd.tanggal,
                      });
                    }
                  }}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1 bg-white"
                >
                  <option value="__new_first__">
                    Stok 1 — Tgl {formatTanggalID(newProd.tanggal)} (Baru)
                  </option>
                  {globalBatches.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.batch_label} — Tgl {formatTanggalID(b.tanggal)}
                    </option>
                  ))}
                  <option value="__custom__">Ketik urutan stok manual...</option>
                </select>
                {newProd.batch_mode === "custom" && (
                  <input
                    type="text"
                    placeholder="Mis: Stok 2 / Stok Tambahan"
                    value={newProd.batch_label}
                    onChange={(e) => setNewProd({ ...newProd, batch_label: e.target.value })}
                    className="w-full border rounded-lg px-3 py-1.5 text-sm mt-1.5"
                    required
                  />
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs text-slate-500">Foto Produk (Opsional)</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                  <select
                    value={
                      PRESET_IMAGES.some((img) => img.value === newProd.image_url)
                        ? newProd.image_url
                        : "__custom__"
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewProd({
                        ...newProd,
                        image_url: val === "__custom__" ? newProd.image_url : val,
                      });
                    }}
                    className="border rounded-lg px-3 py-2 text-xs bg-white"
                  >
                    {PRESET_IMAGES.map((img) => (
                      <option key={img.label} value={img.value}>
                        {img.label}
                      </option>
                    ))}
                    <option value="__custom__">URL Gambar Custom...</option>
                  </select>
                  <input
                    type="text"
                    placeholder="/images/altus-white.jpg atau https://..."
                    value={newProd.image_url}
                    onChange={(e) => setNewProd({ ...newProd, image_url: e.target.value })}
                    className="border rounded-lg px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">Batal</button>
              <button type="submit" className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg font-medium">Simpan Produk</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL EDIT PRODUK */}
      {isAdmin && editProd && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleUpdateProduct} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800">Edit Produk</h2>
              <button type="button" onClick={() => setEditProd(null)} className="text-slate-400"><X size={18} /></button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditProd({ ...editProd, is_gratis: false })}
                className={`p-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  !editProd.is_gratis
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 text-slate-600"
                }`}
              >
                <Banknote size={14} /> Stok Berbayar
              </button>
              <button
                type="button"
                onClick={() => setEditProd({ ...editProd, is_gratis: true, harga_asli: 0 })}
                className={`p-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  editProd.is_gratis
                    ? "border-purple-600 bg-purple-50 text-purple-800"
                    : "border-slate-200 text-slate-600"
                }`}
              >
                <Gift size={14} /> Gratis / Bonus
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-500">Kode Barang</label>
                <input type="text" value={editProd.kode} onChange={(e) => setEditProd({ ...editProd, kode: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Nama Barang</label>
                <input type="text" value={editProd.nama} onChange={(e) => setEditProd({ ...editProd, nama: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Kategori</label>
                <div className="flex gap-1.5 mt-1">
                  <select value={editProd.kategori} onChange={(e) => setEditProd({ ...editProd, kategori: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm bg-white">
                    {categories.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                  <button type="button" onClick={() => handleAddCategory("edit")} className="px-2.5 bg-slate-100 border rounded-lg"><Plus size={16} /></button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500">Satuan</label>
                  <input type="text" value={editProd.satuan} onChange={(e) => setEditProd({ ...editProd, satuan: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Harga Asli (Rp)</label>
                  <input
                    type="number"
                    value={editProd.is_gratis ? 0 : editProd.harga_asli}
                    disabled={editProd.is_gratis}
                    onChange={(e) => setEditProd({ ...editProd, harga_asli: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm mt-1 disabled:bg-purple-50 disabled:text-purple-700"
                    required={!editProd.is_gratis}
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500">Foto Produk</label>
                <select
                  value={
                    PRESET_IMAGES.some((img) => img.value === (editProd.image_url || ""))
                      ? editProd.image_url || ""
                      : "__custom__"
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditProd({
                      ...editProd,
                      image_url: val === "__custom__" ? editProd.image_url : val,
                    });
                  }}
                  className="w-full border rounded-lg px-3 py-2 text-xs bg-white mt-1"
                >
                  {PRESET_IMAGES.map((img) => (
                    <option key={img.label} value={img.value}>
                      {img.label}
                    </option>
                  ))}
                  <option value="__custom__">URL Gambar Custom...</option>
                </select>
                <input
                  type="text"
                  placeholder="/images/altus-white.jpg atau https://..."
                  value={editProd.image_url || ""}
                  onChange={(e) => setEditProd({ ...editProd, image_url: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-xs mt-1.5"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditProd(null)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">Batal</button>
              <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg font-medium">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL UPDATE STOK */}
      {isAdmin && selectedProd && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleAdjustStock} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-800">Update Stok: {selectedProd.kode} - {selectedProd.nama}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sisa saat ini: <span className="font-semibold text-slate-700">{selectedProd.stok_saat_ini} {selectedProd.satuan}</span>
                </p>
              </div>
              <button type="button" onClick={() => setSelectedProd(null)} className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600">Pilih Urutan / Tanggal Stok</label>
                <select
                  value={
                    adjForm.batch_mode === "new_batch"
                      ? "__new_batch__"
                      : adjForm.batch_mode === "custom"
                      ? "__custom__"
                      : `${adjForm.batch_label}__${adjForm.tanggal}`
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__new_batch__") {
                      setAdjForm({
                        ...adjForm,
                        batch_mode: "new_batch",
                        batch_label: `Stok ${nextBatchNumberForSelected}`,
                        tanggal: todayStr(),
                      });
                    } else if (val === "__custom__") {
                      setAdjForm({
                        ...adjForm,
                        batch_mode: "custom",
                      });
                    } else {
                      const [lbl, tgl] = val.split("__");
                      setAdjForm({
                        ...adjForm,
                        batch_mode: "existing",
                        batch_label: lbl,
                        tanggal: tgl || adjForm.tanggal,
                      });
                    }
                  }}
                  className="w-full border border-blue-200 bg-blue-50/40 rounded-lg px-3 py-2 text-sm mt-1 font-medium text-slate-800"
                >
                  <option value="__new_batch__">
                    + Gelombang Baru: Stok {nextBatchNumberForSelected} ({formatTanggalID(adjForm.batch_mode === "new_batch" ? adjForm.tanggal : todayStr())})
                  </option>
                  {selectedProdBatches.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.batch_label} — {formatTanggalID(b.tanggal)} (+{b.totalQty} {selectedProd.satuan}{b.is_gratis ? " • Gratis" : ""})
                    </option>
                  ))}
                  <option value="__custom__">Ketik label urutan stok manual...</option>
                </select>

                {adjForm.batch_mode === "custom" && (
                  <input
                    type="text"
                    placeholder="Mis: Stok 2 Susulan"
                    value={adjForm.batch_label}
                    onChange={(e) => setAdjForm({ ...adjForm, batch_label: e.target.value })}
                    className="w-full border rounded-lg px-3 py-1.5 text-sm mt-1.5"
                    required
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500">
                    Tanggal ({formatTanggalID(adjForm.tanggal)})
                  </label>
                  <input
                    type="date"
                    value={adjForm.tanggal}
                    onChange={(e) => setAdjForm({ ...adjForm, tanggal: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Label Urutan Tercatat</label>
                  <input
                    type="text"
                    value={adjForm.batch_label}
                    onChange={(e) => setAdjForm({ ...adjForm, batch_label: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm mt-1 bg-slate-50"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-500">Jenis Perubahan</label>
                <select value={adjForm.tipe} onChange={(e) => setAdjForm({ ...adjForm, tipe: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1 bg-white">
                  {!selectedProd.is_gratis && (
                    <option value="masuk">Stok Masuk Berbayar / Reguler (+)</option>
                  )}
                  <option value="masuk_gratis">Stok Masuk Gratis / Bonus (+)</option>
                  <option value="retur">Retur ke Toko (-)</option>
                  <option value="rusak">Barang Rusak (-)</option>
                  <option value="sampel">Sampel Promosi (-)</option>
                </select>
                {adjForm.tipe === "masuk_gratis" && (
                  <p className="text-[11px] text-purple-700 bg-purple-50 px-2.5 py-1.5 rounded-lg mt-1.5">
                    Dicatat sebagai stok fisik gratis/bonus tanpa menambah nilai kewajiban setor uang.
                  </p>
                )}
              </div>
              <div>
                <label className="text-xs text-slate-500">Jumlah ({selectedProd.satuan})</label>
                <input type="number" min="1" value={adjForm.qty} onChange={(e) => setAdjForm({ ...adjForm, qty: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Catatan</label>
                <input type="text" placeholder={adjForm.tipe === "masuk_gratis" ? "Mis: Bonus pembelian / sampel dari pusat" : "Keterangan tambahan..."} value={adjForm.catatan} onChange={(e) => setAdjForm({ ...adjForm, catatan: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedProd(null)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">Batal</button>
              <button type="submit" className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg font-medium">Simpan</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}