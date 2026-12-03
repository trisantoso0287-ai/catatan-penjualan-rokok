import React, { useEffect, useState } from "react";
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
import { Plus, Trash2, X } from "lucide-react";

const todayStr = () => new Date().toISOString().split("T")[0];

export default function Setoran() {
  const { isAdmin } = useOutletContext();
  const [deposits, setDeposits] = useState([]);
  const [totalWajibSetor, setTotalWajibSetor] = useState(0);
  const [showAddModal, setShowAddModal] = useState(false);

  const [form, setForm] = useState({
    tanggal: todayStr(),
    nominal: "",
    metode: "Transfer",
    batch_label: "Stok 1",
    catatan: "",
  });

  useEffect(() => {
    const unsubDep = onSnapshot(query(collection(db, "deposits"), orderBy("tanggal", "desc")), (snap) =>
      setDeposits(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const unsubSales = onSnapshot(collection(db, "sales"), (snap) => {
      setTotalWajibSetor(snap.docs.reduce((sum, d) => sum + (d.data().total_harga_asli || 0), 0));
    });
    return () => {
      unsubDep();
      unsubSales();
    };
  }, []);

  const totalSudahDisetor = deposits.reduce((sum, d) => sum + (d.nominal || 0), 0);
  const sisaKewajiban = Math.max(0, totalWajibSetor - totalSudahDisetor);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nominal = Number(form.nominal);
    if (nominal <= 0) return;

    await addDoc(collection(db, "deposits"), {
      tanggal: form.tanggal,
      nominal,
      metode: form.metode,
      batch_label: form.batch_label.trim() || "Stok 1",
      catatan: form.catatan.trim() || "-",
      created_at: serverTimestamp(),
    });

    setForm({ tanggal: todayStr(), nominal: "", metode: "Transfer", batch_label: form.batch_label, catatan: "" });
    setShowAddModal(false);
  };

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Riwayat Setoran ke Toko</h1>
          <p className="text-sm text-slate-500">Perbandingan kewajiban setor (harga asli) vs uang yang sudah disetor</p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setShowAddModal(true)}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 shadow-sm w-fit"
          >
            <Plus size={18} /> Catat Setoran
          </button>
        )}
      </div>

      {/* Ringkasan 3 Kartu */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">Total Wajib Setor (Barang Laku)</p>
          <p className="text-lg font-bold text-slate-800">Rp {totalWajibSetor.toLocaleString("id-ID")}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">Total Sudah Disetor</p>
          <p className="text-lg font-bold text-emerald-700">Rp {totalSudahDisetor.toLocaleString("id-ID")}</p>
        </div>
        <div className="bg-amber-50 p-4 rounded-xl border border-amber-200">
          <p className="text-xs text-amber-700">Sisa Kewajiban Setor</p>
          <p className="text-lg font-bold text-amber-900">Rp {sisaKewajiban.toLocaleString("id-ID")}</p>
        </div>
      </div>

      {/* Daftar Riwayat */}
      <div className="bg-white rounded-xl border border-slate-200 divide-y text-sm">
        {deposits.length === 0 ? (
          <p className="p-4 text-center text-slate-400">Belum ada riwayat setoran.</p>
        ) : (
          deposits.map((d) => (
            <div key={d.id} className="p-3.5 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-slate-500">{d.tanggal}</span>
                  <span className="text-xs bg-slate-100 px-2 py-0.5 rounded font-medium">{d.metode}</span>
                  {d.batch_label && (
                    <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-medium">{d.batch_label}</span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{d.catatan}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-bold text-emerald-700">Rp {d.nominal.toLocaleString("id-ID")}</span>
                {isAdmin && (
                  <button
                    onClick={() => window.confirm("Hapus catatan setoran ini?") && deleteDoc(doc(db, "deposits", d.id))}
                    className="text-rose-500 hover:bg-rose-50 p-1.5 rounded-lg"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* MODAL CATAT SETORAN */}
      {isAdmin && showAddModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleSubmit} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="font-bold text-slate-800">Catat Setoran ke Toko</h2>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400"><X size={18} /></button>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500">Tanggal Setor</label>
                  <input type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Urutan Stok</label>
                  <input type="text" placeholder="Stok 1" value={form.batch_label} onChange={(e) => setForm({ ...form, batch_label: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500">Nominal (Rp)</label>
                <input type="number" placeholder="Contoh: 1000000" value={form.nominal} onChange={(e) => setForm({ ...form, nominal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
              </div>
              <div>
                <label className="text-xs text-slate-500">Metode</label>
                <select value={form.metode} onChange={(e) => setForm({ ...form, metode: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1 bg-white">
                  <option value="Transfer">Transfer</option>
                  <option value="Tunai">Tunai</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-500">Catatan</label>
                <input type="text" placeholder="Mis: Setoran hari Jumat" value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">Batal</button>
              <button type="submit" className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg font-medium">Simpan Setoran</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}