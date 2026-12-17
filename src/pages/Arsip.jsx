import React, { useEffect, useState } from "react";
import { db } from "../firebase";
import {
  collection,
  onSnapshot,
  addDoc,
  serverTimestamp,
  query,
  orderBy,
} from "firebase/firestore";
import { Archive, Lock, Share2, Check } from "lucide-react";

export default function Arsip() {
  const [archives, setArchives] = useState([]);
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [periode, setPeriode] = useState(() => new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const u1 = onSnapshot(
      query(collection(db, "monthly_archives"), orderBy("periode", "desc")),
      (s) => setArchives(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "products"), (s) =>
      setProducts(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(collection(db, "sales"), (s) =>
      setSales(s.docs.map((d) => ({ id: d.id, ...d.data() })))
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

  const handleTutupBuku = async () => {
    const ok = window.confirm(
      `Simpan arsip tutup buku untuk periode ${periode}? Sisa stok saat ini akan dicatat sebagai stok akhir bulan.`
    );
    if (!ok) return;

    const salesBulan = sales.filter((s) => (s.tanggal_jual || "").startsWith(periode));
    const depositsBulan = deposits.filter((d) => (d.tanggal || "").startsWith(periode));

    const totalWajibSetor = salesBulan
      .filter((x) => !x.is_gratis && x.status === "Lunas")
      .reduce((s, x) => s + (Number(x.total_harga_asli) || 0), 0);
    const totalDisetor = depositsBulan.reduce((s, x) => s + (x.nominal || 0), 0);
    const totalLaba = salesBulan.reduce((s, x) => s + (x.keuntungan_bersih || 0), 0);
    const totalNilaiStokAkhir = products.reduce(
      (s, p) => s + (p.stok_saat_ini || 0) * (p.harga_asli || 0),
      0
    );

    await addDoc(collection(db, "monthly_archives"), {
      periode,
      ringkasan_keuangan: {
        total_wajib_setor: totalWajibSetor,
        total_disetor: totalDisetor,
        total_laba_bersih: totalLaba,
        nilai_stok_akhir: totalNilaiStokAkhir,
      },
      snapshot_stok_akhir: products.map((p) => ({
        kode: p.kode,
        nama: p.nama,
        satuan: p.satuan,
        harga_asli: p.harga_asli,
        stok_akhir: p.stok_saat_ini,
      })),
      closed_at: serverTimestamp(),
    });

    alert(`Arsip periode ${periode} berhasil disimpan!`);
  };

  const handleCopyDistributorLink = () => {
    const url = `${window.location.origin}/distributor`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Arsip Bulanan & Akses Toko</h1>
          <p className="text-sm text-slate-500">Tutup buku bulanan & bagikan tautan read-only ke distributor</p>
        </div>
        <button
          onClick={handleCopyDistributorLink}
          className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 w-fit"
        >
          {copied ? <Check size={15} /> : <Share2 size={15} />}
          {copied ? "Link Disalin!" : "Salin Link Distributor (Read-Only)"}
        </button>
      </div>

      {/* Form Tutup Buku Bulanan */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row items-start sm:items-end gap-3">
        <div>
          <label className="text-xs text-slate-500">Pilih Periode Bulan</label>
          <input
            type="month"
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="block border rounded-lg px-3 py-2 text-sm mt-1"
          />
        </div>
        <button
          onClick={handleTutupBuku}
          className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 h-[38px]"
        >
          <Lock size={15} /> Simpan Arsip / Tutup Buku
        </button>
      </div>

      {/* Daftar Arsip Bulanan */}
      <div className="space-y-4">
        {archives.length === 0 ? (
          <div className="bg-white p-8 rounded-xl border text-center text-sm text-slate-400">
            Belum ada arsip bulanan yang disimpan.
          </div>
        ) : (
          archives.map((arc) => (
            <div key={arc.id} className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="font-bold text-slate-800 flex items-center gap-2">
                  <Archive size={16} className="text-emerald-600" /> Periode {arc.periode}
                </h3>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-slate-50 p-2.5 rounded-lg">
                  <span className="text-slate-500">Wajib Setor</span>
                  <p className="font-bold text-slate-800">
                    Rp {(arc.ringkasan_keuangan?.total_wajib_setor || 0).toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="bg-emerald-50 p-2.5 rounded-lg">
                  <span className="text-emerald-700">Disetor</span>
                  <p className="font-bold text-emerald-900">
                    Rp {(arc.ringkasan_keuangan?.total_disetor || 0).toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="bg-blue-50 p-2.5 rounded-lg">
                  <span className="text-blue-700">Nilai Stok Akhir</span>
                  <p className="font-bold text-blue-900">
                    Rp {(arc.ringkasan_keuangan?.nilai_stok_akhir || 0).toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="bg-amber-50 p-2.5 rounded-lg">
                  <span className="text-amber-800">Laba Bersih Anda</span>
                  <p className="font-bold text-amber-950">
                    Rp {(arc.ringkasan_keuangan?.total_laba_bersih || 0).toLocaleString("id-ID")}
                  </p>
                </div>
              </div>

              <div className="text-xs text-slate-600 pt-1">
                <span className="font-semibold">Sisa Stok Akhir: </span>
                {(arc.snapshot_stok_akhir || [])
                  .map((p) => `${p.kode} (${p.stok_akhir} ${p.satuan})`)
                  .join(" • ")}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}