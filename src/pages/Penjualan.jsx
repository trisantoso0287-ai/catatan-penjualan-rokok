import React, { useState, useEffect } from "react";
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
} from "firebase/firestore";
import { Plus, Trash2, MessageSquare, ShoppingCart, CheckCircle2, Pencil, X } from "lucide-react";

const todayStr = () => new Date().toISOString().split("T")[0];

export default function Penjualan() {
  const { isAdmin } = useOutletContext();
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [tab, setTab] = useState("manual");

  const [form, setForm] = useState({
    tanggal_jual: todayStr(),
    nama_pembeli: "",
    no_wa: "",
    ongkir: "",
    bayar_awal: "",
    lunas_langsung: true,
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
      setSales(snap.docs.slice(0, 30).map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      unsubProd();
      unsubSales();
    };
  }, []);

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
      transaction.set(doc(collection(db, "sales")), { ...salePayload, created_at: serverTimestamp() });
    });
  };

  const handleDeleteSale = async (sale) => {
    if (!window.confirm(`Hapus transaksi ${sale.nama_pembeli}? Stok akan dikembalikan otomatis.`)) return;
    try {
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
        transaction.delete(doc(db, "sales", sale.id));
      });
    } catch (err) {
      alert("Gagal menghapus: " + err.message);
    }
  };

  const handleUpdateSale = async (e) => {
    e.preventDefault();
    if (!editSale) return;
    const ongkirBaru = Number(editSale.ongkir) || 0;
    const labaBaru = (editSale.total_tagihan || 0) - (editSale.total_harga_asli || 0) - ongkirBaru;
    await updateDoc(doc(db, "sales", editSale.id), {
      tanggal_jual: editSale.tanggal_jual,
      nama_pembeli: editSale.nama_pembeli.trim(),
      no_wa: (editSale.no_wa || "").trim(),
      ongkir: ongkirBaru,
      keuntungan_bersih: labaBaru,
    });
    setEditSale(null);
  };

  const detailItems = items
    .map((it) => {
      const prod = products.find((p) => p.id === it.product_id);
      if (!prod) return null;
      const qty = Number(it.qty) || 0;
      const hargaJual = Number(it.harga_jual) || 0;
      return {
        product_id: prod.id,
        kode: prod.kode,
        nama: prod.nama,
        satuan: prod.satuan,
        qty,
        harga_asli_locked: prod.harga_asli,
        harga_jual: hargaJual,
        subtotal_asli: qty * prod.harga_asli,
        subtotal_jual: qty * hargaJual,
      };
    })
    .filter(Boolean);

  const totalAsli = detailItems.reduce((s, i) => s + i.subtotal_asli, 0);
  const totalTagihan = detailItems.reduce((s, i) => s + i.subtotal_jual, 0);
  const ongkirNum = Number(form.ongkir) || 0;
  const keuntunganBersih = totalTagihan - totalAsli - ongkirNum;

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (detailItems.length === 0) return alert("Pilih minimal 1 produk.");
    const bayar = form.lunas_langsung ? totalTagihan : Number(form.bayar_awal) || 0;
    const sisa = Math.max(0, totalTagihan - bayar);
    const status = sisa === 0 ? "Lunas" : bayar > 0 ? "Cicilan" : "Belum Lunas";

    try {
      await saveSaleTransaction({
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
        riwayat_cicilan: bayar > 0 ? [{ tanggal: form.tanggal_jual, nominal: bayar, catatan: status === "Lunas" ? "Bayar lunas" : "DP" }] : [],
      });
      setForm({ tanggal_jual: todayStr(), nama_pembeli: "", no_wa: "", ongkir: "", bayar_awal: "", lunas_langsung: true });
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
        const prod = products.find((p) => p.kode.toUpperCase() === (kodeRaw || "").toUpperCase());
        if (!prod) return { valid: false, error: `Baris ${idx + 1}: Kode "${kodeRaw}" tidak ditemukan` };
        const qty = Number(qtyRaw);
        const harga_jual = Number(hargaRaw);
        if (!qty || !harga_jual) return { valid: false, error: `Baris ${idx + 1}: Qty/Harga tidak valid` };
        parsedItems.push({
          product_id: prod.id, kode: prod.kode, nama: prod.nama, satuan: prod.satuan,
          qty, harga_asli_locked: prod.harga_asli, harga_jual,
          subtotal_asli: qty * prod.harga_asli, subtotal_jual: qty * harga_jual,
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
          tanggal_jual, nama_pembeli: pembeli, no_wa: waRaw, items: parsedItems, ongkir,
          total_harga_asli, total_tagihan, keuntungan_bersih: total_tagihan - total_harga_asli - ongkir,
          total_dibayar, sisa_utang, status, tanggal_lunas: status === "Lunas" ? tanggal_jual : null,
          riwayat_cicilan: total_dibayar > 0 ? [{ tanggal: tanggal_jual, nominal: total_dibayar, catatan: isLunas ? "Bayar lunas" : "DP" }] : [],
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

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Penjualan & Penyaluran</h1>
          <p className="text-sm text-slate-500">D'Magnus • Riwayat Transaksi Penjualan</p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setShowAddModal(true)}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 shadow-sm w-fit"
          >
            <Plus size={18} /> Tambah Penjualan
          </button>
        )}
      </div>

      {/* Tabel Riwayat Penjualan */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b text-xs">
            <tr>
              <th className="p-3">Tanggal</th>
              <th className="p-3">Pembeli & Barang</th>
              <th className="p-3 text-right">Wajib Setor</th>
              <th className="p-3 text-right">Tagihan</th>
              <th className="p-3 text-right">Laba Bersih</th>
              <th className="p-3 text-center">Status</th>
              {isAdmin && <th className="p-3 text-center">Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {sales.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="p-3 font-mono text-xs">{s.tanggal_jual}</td>
                <td className="p-3">
                  <div className="font-medium text-slate-800">{s.nama_pembeli}</div>
                  <div className="text-xs text-slate-500">
                    {(s.items || []).map((i) => `${i.kode}×${i.qty}`).join(", ")}
                  </div>
                </td>
                <td className="p-3 text-right text-amber-700 font-medium">Rp {(s.total_harga_asli || 0).toLocaleString("id-ID")}</td>
                <td className="p-3 text-right font-medium">Rp {(s.total_tagihan || 0).toLocaleString("id-ID")}</td>
                <td className="p-3 text-right text-emerald-700 font-medium">Rp {(s.keuntungan_bersih || 0).toLocaleString("id-ID")}</td>
                <td className="p-3 text-center">
                  <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${s.status === "Lunas" ? "bg-emerald-100 text-emerald-800" : s.status === "Cicilan" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800"}`}>
                    {s.status}
                  </span>
                </td>
                {isAdmin && (
                  <td className="p-3">
                    <div className="flex items-center justify-center gap-1.5">
                      <button onClick={() => setEditSale({ ...s })} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg border border-blue-200"><Pencil size={14} /></button>
                      <button onClick={() => handleDeleteSale(s)} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200"><Trash2 size={14} /></button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* MODAL TAMBAH PENJUALAN (MANUAL & WA) */}
      {isAdmin && showAddModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex bg-slate-100 p-1 rounded-lg">
                <button onClick={() => setTab("manual")} className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${tab === "manual" ? "bg-white text-slate-800 shadow-sm" : "text-slate-600"}`}>
                  <ShoppingCart size={14} /> Input Manual
                </button>
                <button onClick={() => setTab("wa")} className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${tab === "wa" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600"}`}>
                  <MessageSquare size={14} /> Import WA
                </button>
              </div>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
            </div>

            {tab === "manual" ? (
              <form onSubmit={handleManualSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-slate-500">Tanggal</label>
                    <input type="date" value={form.tanggal_jual} onChange={(e) => setForm({ ...form, tanggal_jual: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500">Nama Pembeli</label>
                    <input type="text" placeholder="Pak Budi" value={form.nama_pembeli} onChange={(e) => setForm({ ...form, nama_pembeli: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500">No. WA</label>
                    <input type="text" placeholder="0812xxxx" value={form.no_wa} onChange={(e) => setForm({ ...form, no_wa: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-semibold text-slate-700">Daftar Barang</label>
                    <button type="button" onClick={() => setItems([...items, { product_id: "", qty: 1, harga_jual: "" }])} className="text-xs text-emerald-700 font-medium flex items-center gap-1"><Plus size={14} /> Tambah Item</button>
                  </div>
                  {items.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50 p-2 rounded-lg border">
                      <select value={it.product_id} onChange={(e) => { const n = [...items]; n[idx].product_id = e.target.value; setItems(n); }} className="sm:col-span-5 border rounded-lg px-2 py-1.5 text-sm bg-white" required>
                        <option value="">-- Pilih Produk --</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.kode} - {p.nama} (Stok: {p.stok_saat_ini})</option>)}
                      </select>
                      <input type="number" min="1" placeholder="Qty" value={it.qty} onChange={(e) => { const n = [...items]; n[idx].qty = e.target.value; setItems(n); }} className="sm:col-span-2 border rounded-lg px-2 py-1.5 text-sm bg-white" required />
                      <input type="number" placeholder="Harga Jual" value={it.harga_jual} onChange={(e) => { const n = [...items]; n[idx].harga_jual = e.target.value; setItems(n); }} className="sm:col-span-4 border rounded-lg px-2 py-1.5 text-sm bg-white" required />
                      <div className="sm:col-span-1 flex justify-end items-center">
                        {items.length > 1 && <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="text-rose-500 p-1"><Trash2 size={15} /></button>}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t">
                  <div>
                    <label className="text-xs text-slate-500">Ongkir (Rp)</label>
                    <input type="number" placeholder="0" value={form.ongkir} onChange={(e) => setForm({ ...form, ongkir: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
                  </div>
                  <div className="flex items-center mt-4">
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input type="checkbox" checked={form.lunas_langsung} onChange={(e) => setForm({ ...form, lunas_langsung: e.target.checked })} /> Lunas Langsung
                    </label>
                  </div>
                  {!form.lunas_langsung && (
                    <div>
                      <label className="text-xs text-slate-500">DP / Bayar Awal</label>
                      <input type="number" placeholder="0" value={form.bayar_awal} onChange={(e) => setForm({ ...form, bayar_awal: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
                    </div>
                  )}
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div><span className="text-slate-500">Tagihan</span><p className="font-bold">Rp {totalTagihan.toLocaleString("id-ID")}</p></div>
                  <div><span className="text-slate-500">Wajib Setor</span><p className="font-bold text-amber-700">Rp {totalAsli.toLocaleString("id-ID")}</p></div>
                  <div><span className="text-slate-500">Ongkir</span><p className="font-bold">Rp {ongkirNum.toLocaleString("id-ID")}</p></div>
                  <div><span className="text-slate-500">Laba Bersih</span><p className="font-bold text-emerald-700">Rp {keuntunganBersih.toLocaleString("id-ID")}</p></div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t">
                  <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">Batal</button>
                  <button type="submit" className="px-5 py-2 text-sm bg-emerald-600 text-white rounded-lg font-medium">Simpan Transaksi</button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="text-xs bg-emerald-50 border border-emerald-200 p-3 rounded-lg text-emerald-900">
                  <code>TANGGAL | PEMBELI | KODE:QTY:HARGA, KODE2:QTY2:HARGA2 | ONGKIR | LUNAS/DP | NO_WA</code>
                </div>
                <textarea rows="4" placeholder="Tempel teks WA..." value={waText} onChange={(e) => setWaText(e.target.value)} className="w-full border rounded-lg p-3 text-sm font-mono" />
                <div className="flex gap-2">
                  <button type="button" onClick={handleParseWA} className="bg-slate-800 text-white px-4 py-2 rounded-lg text-xs font-medium">Pratinjau</button>
                  {waPreview.some((r) => r.valid) && (
                    <button type="button" onClick={handleSaveWA} className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1"><CheckCircle2 size={14} /> Simpan Semua</button>
                  )}
                </div>
                {waPreview.map((row, idx) => (
                  <div key={idx} className={`p-2 rounded-lg text-xs border ${row.valid ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
                    {row.valid ? `${row.payload.tanggal_jual} — ${row.payload.nama_pembeli} (Rp ${row.payload.total_tagihan.toLocaleString("id-ID")})` : row.error}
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
              <h2 className="font-bold text-slate-800">Edit Transaksi</h2>
              <button type="button" onClick={() => setEditSale(null)} className="text-slate-400"><X size={18} /></button>
            </div>
            <div className="space-y-3">
              <div><label className="text-xs text-slate-500">Tanggal</label><input type="date" value={editSale.tanggal_jual} onChange={(e) => setEditSale({ ...editSale, tanggal_jual: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required /></div>
              <div><label className="text-xs text-slate-500">Pembeli</label><input type="text" value={editSale.nama_pembeli} onChange={(e) => setEditSale({ ...editSale, nama_pembeli: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" required /></div>
              <div><label className="text-xs text-slate-500">No. WA</label><input type="text" value={editSale.no_wa || ""} onChange={(e) => setEditSale({ ...editSale, no_wa: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" /></div>
              <div><label className="text-xs text-slate-500">Ongkir (Rp)</label><input type="number" value={editSale.ongkir} onChange={(e) => setEditSale({ ...editSale, ongkir: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm mt-1" /></div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditSale(null)} className="px-4 py-2 text-sm text-slate-600 rounded-lg">Batal</button>
              <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg font-medium">Simpan</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}