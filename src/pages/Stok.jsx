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
import { Plus, PackagePlus, Calendar, Pencil, Trash2, X } from "lucide-react";

const DEFAULT_KATEGORI = ["Rokok", "Konektor", "Spoit", "Lainnya"];
const todayStr = () => new Date().toISOString().split("T")[0];

export default function Stok() {
  const { isAdmin } = useOutletContext();
  const [products, setProducts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [categories, setCategories] = useState(DEFAULT_KATEGORI);
  const [loading, setLoading] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newProd, setNewProd] = useState({
    kode: "",
    nama: "",
    kategori: "Rokok",
    satuan: "Slop",
    harga_asli: "",
    stok_awal: "",
    tanggal: todayStr(),
    batch_label: "Stok 1",
  });

  const [editProd, setEditProd] = useState(null);
  const [selectedProd, setSelectedProd] = useState(null);
  const [adjForm, setAdjForm] = useState({
    tipe: "masuk",
    qty: "",
    tanggal: todayStr(),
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
      setLogs(snap.docs.slice(0, 50).map((d) => ({ id: d.id, ...d.data() })));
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

  const handleAddProduct = async (e) => {
    e.preventDefault();
    const harga = Number(newProd.harga_asli);
    const stokAwal = Number(newProd.stok_awal) || 0;

    const docRef = await addDoc(collection(db, "products"), {
      kode: newProd.kode.trim().toUpperCase(),
      nama: newProd.nama.trim(),
      kategori: newProd.kategori,
      satuan: newProd.satuan.trim(),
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
        qty: stokAwal,
        harga_asli_snapshot: harga,
        tanggal: newProd.tanggal,
        batch_label: newProd.batch_label.trim() || "Stok 1",
        catatan: "Stok awal produk baru",
        created_at: serverTimestamp(),
      });
    }

    setNewProd({
      kode: "",
      nama: "",
      kategori: "Rokok",
      satuan: "Slop",
      harga_asli: "",
      stok_awal: "",
      tanggal: todayStr(),
      batch_label: newProd.batch_label || "Stok 1",
    });
    setShowAddModal(false);
  };

  const handleUpdateProduct = async (e) => {
    e.preventDefault();
    if (!editProd) return;
    await updateDoc(doc(db, "products", editProd.id), {
      kode: editProd.kode.trim().toUpperCase(),
      nama: editProd.nama.trim(),
      kategori: editProd.kategori,
      satuan: editProd.satuan.trim(),
      harga_asli: Number(editProd.harga_asli),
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

  const handleAdjustStock = async (e) => {
    e.preventDefault();
    if (!selectedProd) return;
    const qtyNum = Number(adjForm.qty);
    if (qtyNum <= 0) return alert("Jumlah harus lebih dari 0");

    const delta = adjForm.tipe === "masuk" ? qtyNum : -qtyNum;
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
          tipe: adjForm.tipe,
          qty: qtyNum,
          harga_asli_snapshot: selectedProd.harga_asli,
          tanggal: adjForm.tanggal,
          batch_label: adjForm.batch_label.trim() || "Stok 1",
          catatan: adjForm.catatan.trim() || "-",
          created_at: serverTimestamp(),
        });
      });

      setSelectedProd(null);
      setAdjForm({ tipe: "masuk", qty: "", tanggal: todayStr(), batch_label: adjForm.batch_label || "Stok 1", catatan: "" });
    } catch (err) {
      alert(err.message);
    }
  };

  const groupedLogs = useMemo(() => {
    const activeIds = new Set(products.map((p) => p.id));
    return logs
      .filter((log) => activeIds.has(log.product_id))
      .reduce((acc, log) => {
        const tgl = log.tanggal || "Tanpa Tanggal";
        if (!acc[tgl]) acc[tgl] = [];
        acc[tgl].push(log);
        return acc;
      }, {});
  }, [logs, products]);

  const totalNilaiStok = products.reduce((acc, p) => acc + (p.stok_saat_ini || 0) * (p.harga_asli || 0), 0);

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Stok Barang — D'Magnus</h1>
          <p className="text-sm text-slate-500">Karangdaleman • Master Produk & Riwayat Stok</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-xl">
            <p className="text-[11px] text-emerald-700">Nilai Sisa Stok (Harga Asli)</p>
            <p className="text-base font-bold text-emerald-900">Rp {totalNilaiStok.toLocaleString("id-ID")}</p>
          </div>
          {isAdmin && (
            <button
              onClick={() => setShowAddModal(true)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 shadow-sm"
            >
              <Plus size={18} /> Tambah Produk
            </button>
          )}
        </div>
      </div>

      {/* Tabel Daftar Stok */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b">
            <tr>
              <th className="p-3">Kode</th>
              <th className="p-3">Nama & Kategori</th>
              <th className="p-3 text-right">Harga Asli</th>
              <th className="p-3 text-center">Sisa Stok</th>
              <th className="p-3 text-right">Nilai Stok</th>
              {isAdmin && <th className="p-3 text-center">Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr><td colSpan={isAdmin ? 6 : 5} className="p-4 text-center text-slate-400">Memuat data...</td></tr>
            ) : products.length === 0 ? (
              <tr><td colSpan={isAdmin ? 6 : 5} className="p-4 text-center text-slate-400">Belum ada produk.</td></tr>
            ) : (
              products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="p-3 font-mono font-semibold text-slate-700">{p.kode}</td>
                  <td className="p-3">
                    <div className="font-medium text-slate-800">{p.nama}</div>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{p.kategori}</span>
                  </td>
                  <td className="p-3 text-right">Rp {p.harga_asli.toLocaleString("id-ID")}</td>
                  <td className="p-3 text-center font-bold">
                    {p.stok_saat_ini} <span className="font-normal text-xs text-slate-500">{p.satuan}</span>
                  </td>
                  <td className="p-3 text-right font-medium text-emerald-700">
                    Rp {(p.stok_saat_ini * p.harga_asli).toLocaleString("id-ID")}
                  </td>
                  {isAdmin && (
                    <td className="p-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setSelectedProd(p)}
                          className="text-xs bg-slate-800 text-white px-2.5 py-1.5 rounded-lg hover:bg-slate-700 inline-flex items-center gap-1"
                        >
                          <PackagePlus size={14} /> Stok
                        </button>
                        <button
                          onClick={() => setEditProd({ ...p })}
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
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Riwayat Stok Dikelompokkan per Tanggal */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
        <h3 className="font-semibold text-slate-800 flex items-center gap-2 text-sm">
          <Calendar size={16} className="text-slate-500" /> Riwayat Stok (Grup per Tanggal)
        </h3>
        {Object.keys(groupedLogs).length === 0 ? (
          <p className="text-sm text-slate-400">Belum ada riwayat stok.</p>
        ) : (
          Object.entries(groupedLogs).map(([tanggal, items]) => (
            <div key={tanggal} className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-slate-700">{tanggal}</span>
                <span className="text-xs text-slate-500">{items.length} aktivitas</span>
              </div>
              <div className="divide-y text-sm px-3">
                {items.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-800">{log.kode} - {log.nama}</span>
                        {log.batch_label && (
                          <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-medium">
                            {log.batch_label}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">{log.catatan}</p>
                    </div>
                    <span className={`font-semibold text-xs px-2.5 py-1 rounded-full shrink-0 ${log.tipe === "masuk" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                      {log.tipe === "masuk" ? `+${log.qty}` : `-${log.qty}`} ({log.tipe})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-500">Kode Barang</label>
                <input type="text" placeholder="Mis: RK-01" value={newProd.kode} onChange={(e) => setNewProd({ ...newProd, kode: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Nama Barang</label>
                <input type="text" placeholder="Mis: Altus White" value={newProd.nama} onChange={(e) => setNewProd({ ...newProd, nama: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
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
                <label className="text-xs text-slate-500">Harga Asli (Rp)</label>
                <input type="number" placeholder="100000" value={newProd.harga_asli} onChange={(e) => setNewProd({ ...newProd, harga_asli: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Stok Awal (Opsional)</label>
                <input type="number" min="0" placeholder="Kosongkan jika 0" value={newProd.stok_awal} onChange={(e) => setNewProd({ ...newProd, stok_awal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
              </div>
              <div>
                <label className="text-xs text-slate-500">Tanggal Masuk</label>
                <input type="date" value={newProd.tanggal} onChange={(e) => setNewProd({ ...newProd, tanggal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Urutan Stok</label>
                <input type="text" placeholder="Stok 1" value={newProd.batch_label} onChange={(e) => setNewProd({ ...newProd, batch_label: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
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
          <form onSubmit={handleUpdateProduct} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800">Edit Produk</h2>
              <button type="button" onClick={() => setEditProd(null)} className="text-slate-400"><X size={18} /></button>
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
                  <input type="number" value={editProd.harga_asli} onChange={(e) => setEditProd({ ...editProd, harga_asli: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                </div>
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
          <form onSubmit={handleAdjustStock} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <h2 className="font-bold text-slate-800">Update Stok: {selectedProd.kode} - {selectedProd.nama}</h2>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500">Tanggal</label>
                  <input type="date" value={adjForm.tanggal} onChange={(e) => setAdjForm({ ...adjForm, tanggal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Urutan Stok</label>
                  <input type="text" value={adjForm.batch_label} onChange={(e) => setAdjForm({ ...adjForm, batch_label: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500">Jenis Perubahan</label>
                <select value={adjForm.tipe} onChange={(e) => setAdjForm({ ...adjForm, tipe: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1 bg-white">
                  <option value="masuk">Stok Masuk (+)</option>
                  <option value="retur">Retur ke Toko (-)</option>
                  <option value="rusak">Barang Rusak (-)</option>
                  <option value="sampel">Sampel Promosi (-)</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-500">Jumlah ({selectedProd.satuan})</label>
                <input type="number" min="1" value={adjForm.qty} onChange={(e) => setAdjForm({ ...adjForm, qty: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Catatan</label>
                <input type="text" value={adjForm.catatan} onChange={(e) => setAdjForm({ ...adjForm, catatan: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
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