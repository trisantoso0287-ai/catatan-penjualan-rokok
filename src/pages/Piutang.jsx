import React, { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { db } from "../firebase";
import { collection, onSnapshot, doc, updateDoc, query, orderBy } from "firebase/firestore";
import { Wallet, MessageCircle, Clock, PlusCircle } from "lucide-react";

const todayStr = () => new Date().toISOString().split("T")[0];

export default function Piutang() {
  const { isAdmin } = useOutletContext();
  const [sales, setSales] = useState([]);
  const [selected, setSelected] = useState(null);
  const [cicilan, setCicilan] = useState({ tanggal: todayStr(), nominal: "", catatan: "" });

  useEffect(() => {
    const q = query(collection(db, "sales"), orderBy("tanggal_jual", "asc"));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((s) => s.status !== "Lunas");
      setSales(list);
    });
    return () => unsub();
  }, []);

  const hitungUmurHari = (tgl) => {
    const diff = new Date() - new Date(tgl);
    return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
  };

  const handleTambahCicilan = async (e) => {
    e.preventDefault();
    if (!selected) return;

    const nominal = Number(cicilan.nominal);
    if (nominal <= 0) return alert("Nominal harus lebih dari 0");

    const baruDibayar = (selected.total_dibayar || 0) + nominal;
    const sisaBaru = Math.max(0, selected.total_tagihan - baruDibayar);
    const statusBaru = sisaBaru === 0 ? "Lunas" : "Cicilan";

    const riwayatBaru = [
      ...(selected.riwayat_cicilan || []),
      {
        tanggal: cicilan.tanggal,
        nominal,
        catatan: cicilan.catatan.trim() || (statusBaru === "Lunas" ? "Pelunasan" : "Cicilan"),
      },
    ];

    await updateDoc(doc(db, "sales", selected.id), {
      total_dibayar: baruDibayar,
      sisa_utang: sisaBaru,
      status: statusBaru,
      tanggal_lunas: statusBaru === "Lunas" ? cicilan.tanggal : null,
      riwayat_cicilan: riwayatBaru,
    });

    setSelected(null);
    setCicilan({ tanggal: todayStr(), nominal: "", catatan: "" });
  };

  const handleTagihWA = (s) => {
    const phone = (s.no_wa || "").replace(/[^0-9]/g, "").replace(/^0/, "62");
    const pesan = `Halo ${s.nama_pembeli}, pengingat tagihan D'Magnus tanggal ${s.tanggal_jual}. Total tagihan Rp ${s.total_tagihan.toLocaleString("id-ID")}, sudah dibayar Rp ${(s.total_dibayar || 0).toLocaleString("id-ID")}, sisa Rp ${s.sisa_utang.toLocaleString("id-ID")}. Terima kasih.`;
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(pesan)}`;
    window.open(url, "_blank");
  };

  const totalPiutang = sales.reduce((sum, s) => sum + (s.sisa_utang || 0), 0);

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Daftar Piutang & Cicilan</h1>
          <p className="text-sm text-slate-500">Pantau umur piutang dan catat pembayaran bertahap</p>
        </div>
        <div className="bg-rose-50 border border-rose-200 px-4 py-2 rounded-xl">
          <p className="text-xs text-rose-700">Total Piutang Belum Lunas</p>
          <p className="text-lg font-bold text-rose-900">Rp {totalPiutang.toLocaleString("id-ID")}</p>
        </div>
      </div>

      {sales.length === 0 ? (
        <div className="bg-white p-8 rounded-xl border text-center text-slate-500 text-sm">
          Semua transaksi sudah lunas.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sales.map((s) => {
            const umur = hitungUmurHari(s.tanggal_jual);
            const badgeUmur =
              umur >= 14
                ? "bg-rose-100 text-rose-700"
                : umur >= 7
                ? "bg-amber-100 text-amber-700"
                : "bg-slate-100 text-slate-600";

            return (
              <div key={s.id} className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-bold text-slate-800">{s.nama_pembeli}</h3>
                    <p className="text-xs text-slate-500">
                      Tgl Jual: {s.tanggal_jual} • {(s.items || []).map((i) => `${i.kode}×${i.qty}`).join(", ")}
                    </p>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex items-center gap-1 ${badgeUmur}`}>
                    <Clock size={12} /> {umur} hari
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-lg text-xs">
                  <div>
                    <span className="text-slate-500">Tagihan</span>
                    <p className="font-semibold">Rp {s.total_tagihan.toLocaleString("id-ID")}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Dibayar</span>
                    <p className="font-semibold text-emerald-700">Rp {(s.total_dibayar || 0).toLocaleString("id-ID")}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Sisa Utang</span>
                    <p className="font-bold text-rose-600">Rp {s.sisa_utang.toLocaleString("id-ID")}</p>
                  </div>
                </div>

                {isAdmin && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => setSelected(s)}
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5"
                    >
                      <PlusCircle size={14} /> Tambah Cicilan
                    </button>
                    <button
                      onClick={() => handleTagihWA(s)}
                      className="px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5"
                    >
                      <MessageCircle size={14} className="text-emerald-600" /> Tagih WA
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Tambah Cicilan */}
      {selected && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleTambahCicilan} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div>
              <h2 className="font-bold text-slate-800">Tambah Pembayaran — {selected.nama_pembeli}</h2>
              <p className="text-xs text-rose-600">Sisa utang: Rp {selected.sisa_utang.toLocaleString("id-ID")}</p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-500">Tanggal Bayar</label>
                <input
                  type="date"
                  value={cicilan.tanggal}
                  onChange={(e) => setCicilan({ ...cicilan, tanggal: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  required
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Nominal Pembayaran (Rp)</label>
                <input
                  type="number"
                  max={selected.sisa_utang}
                  placeholder={`Maks: ${selected.sisa_utang}`}
                  value={cicilan.nominal}
                  onChange={(e) => setCicilan({ ...cicilan, nominal: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  required
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Catatan</label>
                <input
                  type="text"
                  placeholder="Mis: Transfer BRI / Tunai"
                  value={cicilan.catatan}
                  onChange={(e) => setCicilan({ ...cicilan, catatan: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 font-medium"
              >
                Simpan Pembayaran
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}