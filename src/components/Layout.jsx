import React from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Wallet,
  Banknote,
  FileText,
  Archive,
  LogOut,
  LogIn,
} from "lucide-react";

const MENU_ITEMS = [
  { path: "/", label: "Dashboard", icon: LayoutDashboard },
  { path: "/stok", label: "Stok", icon: Package },
  { path: "/penjualan", label: "Penjualan", icon: ShoppingCart },
  { path: "/piutang", label: "Piutang", icon: Wallet },
  { path: "/setoran", label: "Setoran", icon: Banknote },
  { path: "/laporan", label: "Laporan", icon: FileText },
  { path: "/arsip", label: "Arsip", icon: Archive },
];

export default function Layout({ user }) {
  const navigate = useNavigate();
  const isAdmin = Boolean(user);

  const visibleMenus = isAdmin
    ? MENU_ITEMS
    : MENU_ITEMS.filter((m) => m.path !== "/arsip");

  const handleLogout = () => {
    if (window.confirm("Keluar dari mode Admin D'Magnus?")) {
      signOut(auth);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar Desktop */}
      <aside className="hidden md:flex md:flex-col w-64 bg-slate-900 text-slate-200 p-4 justify-between shrink-0">
        <div>
          <div className="px-3 py-2 mb-6 border-b border-slate-800 pb-4">
            <h1 className="text-xl font-bold text-white tracking-tight">D'Magnus</h1>
            <p className="text-xs text-emerald-400">Karangdaleman</p>
          </div>
          <nav className="space-y-1">
            {MENU_ITEMS.map(({ path, label, icon: Icon }) => (
              <NavLink
                key={path}
                to={path}
                end={path === "/"}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    isActive
                      ? "bg-emerald-600 text-white"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`
                }
              >
                <Icon size={18} />
                {label}
              </NavLink>
            ))}
          </nav>
        </div>

        {isAdmin ? (
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-300 hover:bg-slate-800 hover:text-red-200 transition"
          >
            <LogOut size={18} />
            Keluar (Admin)
          </button>
        ) : (
          <button
            onClick={() => navigate("/login")}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition"
          >
            <LogIn size={18} />
            Login Admin
          </button>
        )}
      </aside>

      {/* Header Mobile */}
      <header className="md:hidden bg-slate-900 text-white px-4 py-3 flex items-center justify-between sticky top-0 z-30">
        <div>
          <h1 className="font-bold text-base leading-tight">D'Magnus</h1>
          <p className="text-[11px] text-emerald-400">Karangdaleman</p>
        </div>
        {isAdmin ? (
          <button
            onClick={handleLogout}
            className="text-xs bg-slate-800 text-red-300 px-3 py-1.5 rounded-lg flex items-center gap-1"
          >
            <LogOut size={14} /> Keluar
          </button>
        ) : (
          <button
            onClick={() => navigate("/login")}
            className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded-lg flex items-center gap-1 font-medium"
          >
            <LogIn size={14} /> Login
          </button>
        )}
      </header>

      {/* Konten Utama */}
      <main className="flex-1 p-4 md:p-6 max-w-6xl w-full mx-auto">
        <Outlet context={{ isAdmin }} />
      </main>

      {/* Bottom Nav Mobile (scrollable horizontal agar 7 menu muat rapi) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 flex overflow-x-auto z-30">
        {MENU_ITEMS.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === "/"}
            className={({ isActive }) =>
              `flex-1 min-w-[68px] flex flex-col items-center justify-center py-2 text-[11px] font-medium ${
                isActive ? "text-emerald-600" : "text-slate-500"
              }`
            }
          >
            <Icon size={18} className="mb-0.5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}