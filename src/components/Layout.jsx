import React, { useState, useRef, useEffect } from "react";
import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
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
  MoreVertical,
} from "lucide-react";

const MENU_ITEMS = [
  { path: "/", label: "Dashboard", icon: LayoutDashboard, adminOnly: false },
  { path: "/stok", label: "Stok", icon: Package, adminOnly: true },
  { path: "/penjualan", label: "Penjualan", icon: ShoppingCart, adminOnly: false },
  { path: "/piutang", label: "Piutang", icon: Wallet, adminOnly: false },
  { path: "/setoran", label: "Setoran", icon: Banknote, adminOnly: false },
  { path: "/laporan", label: "Laporan", icon: FileText, adminOnly: true },
  { path: "/arsip", label: "Arsip", icon: Archive, adminOnly: true },
];

export default function Layout({ user }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isAdmin = Boolean(user);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dropdownRef = useRef(null);

  const visibleMenus = isAdmin
    ? MENU_ITEMS
    : MENU_ITEMS.filter((m) => !m.adminOnly);

  const activeMenuLabel =
    visibleMenus.find((m) => m.path === location.pathname)?.label || "Karangdaleman";

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setMobileMenuOpen(false);
      }
    };

    if (mobileMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [mobileMenuOpen]);

  const handleLogout = () => {
    setMobileMenuOpen(false);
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
            {visibleMenus.map(({ path, label, icon: Icon }) => (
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

      {/* Header Mobile (Semua menu berada di Titik Tiga kanan atas) */}
      <header className="md:hidden bg-slate-900 text-white px-4 py-3 flex items-center justify-between sticky top-0 z-30 shadow-sm">
        <div>
          <h1 className="font-bold text-base leading-tight">D'Magnus</h1>
          <p className="text-[11px] text-emerald-400">
            Karangdaleman • {activeMenuLabel}
          </p>
        </div>

        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Menu navigasi"
            className={`p-2 rounded-lg transition ${
              mobileMenuOpen
                ? "bg-slate-800 text-emerald-400"
                : "text-slate-200 hover:bg-slate-800"
            }`}
          >
            <MoreVertical size={20} />
          </button>

          {mobileMenuOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 text-slate-700 z-50 max-h-[85vh] overflow-y-auto">
              <div className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Menu Navigasi
              </div>

              {visibleMenus.map(({ path, label, icon: Icon }) => (
                <NavLink
                  key={path}
                  to={path}
                  end={path === "/"}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition ${
                      isActive
                        ? "bg-emerald-50 text-emerald-700 font-semibold"
                        : "text-slate-700 hover:bg-slate-50"
                    }`
                  }
                >
                  <Icon size={17} />
                  <span>{label}</span>
                </NavLink>
              ))}

              <div className="my-1.5 border-t border-slate-100" />

              {isAdmin ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 transition text-left"
                >
                  <LogOut size={17} />
                  <span>Keluar (Admin)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate("/login");
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 transition text-left"
                >
                  <LogIn size={17} />
                  <span>Login Admin</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Konten Utama */}
      <main className="flex-1 p-4 md:p-6 max-w-6xl w-full mx-auto">
        <Outlet context={{ isAdmin }} />
      </main>
    </div>
  );
}