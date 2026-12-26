import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Activity, LogOut, Menu, Shield, Trophy, User, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function Navbar() {
  const { user, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    navigate('/');
  };

  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
      isActive
        ? 'bg-pitch-600/20 text-pitch-400 border border-pitch-500/30'
        : 'text-slate-300 hover:text-white hover:bg-navy-800'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-navy-950/90 backdrop-blur-md border-b border-navy-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
          <div className="h-9 w-9 rounded-lg bg-pitch-600/20 border border-pitch-500/40 flex items-center justify-center">
            <Activity className="h-5 w-5 text-pitch-400" />
          </div>
          <div className="leading-tight">
            <span className="font-bold text-base tracking-tight text-white">Krikbuzz</span>
            <span className="ml-1 text-xs font-semibold uppercase tracking-wider text-pitch-400">Live</span>
          </div>
        </Link>

        <nav className="hidden md:flex items-center gap-1">
          <NavLink to="/" end className={navLinkClass}>
            Live Centre
          </NavLink>
          <NavLink to="/match/demo" className={navLinkClass}>
            Match Room
          </NavLink>
          <NavLink to="/match/demo?tab=predictions" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-navy-800 transition-colors">
            <Trophy className="h-4 w-4 text-pitch-400" />
            Predictions
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={navLinkClass}>
              <Shield className="h-4 w-4 text-amber-400" />
              Admin
            </NavLink>
          )}
        </nav>

        <div className="hidden md:flex items-center gap-2.5">
          {user ? (
            <>
              <Link
                to="/profile"
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-navy-900 border border-navy-700 hover:border-navy-600 text-sm text-slate-200 transition-colors"
              >
                <User className="h-4 w-4 text-pitch-400" />
                <span className="max-w-[130px] truncate">{user.name}</span>
                {user.role === 'admin' && (
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                    Admin
                  </span>
                )}
              </Link>
              <button
                onClick={handleLogout}
                className="btn-secondary !px-3 !py-1.5"
                title="Log out"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden lg:inline">Logout</span>
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn-secondary !py-1.5">
                Log in
              </Link>
              <Link to="/signup" className="btn-primary !py-1.5">
                Sign up
              </Link>
            </>
          )}
        </div>

        <button
          onClick={() => setMobileOpen((v) => !v)}
          className="md:hidden p-2 rounded-lg text-slate-300 hover:bg-navy-800"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-navy-800 bg-navy-900 px-4 py-3 space-y-2">
          <Link to="/" onClick={() => setMobileOpen(false)} className="block px-3 py-2 rounded-lg text-sm font-medium text-slate-200 hover:bg-navy-800">
            Live Centre
          </Link>
          <Link to="/match/demo" onClick={() => setMobileOpen(false)} className="block px-3 py-2 rounded-lg text-sm font-medium text-slate-200 hover:bg-navy-800">
            Match Room
          </Link>
          {isAdmin && (
            <Link to="/admin" onClick={() => setMobileOpen(false)} className="block px-3 py-2 rounded-lg text-sm font-medium text-amber-300 hover:bg-navy-800">
              Admin Dashboard
            </Link>
          )}
          <div className="pt-2 border-t border-navy-800 flex items-center gap-2">
            {user ? (
              <>
                <Link to="/profile" onClick={() => setMobileOpen(false)} className="btn-secondary flex-1">
                  <User className="h-4 w-4" />
                  {user.name}
                </Link>
                <button onClick={handleLogout} className="btn-secondary">
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={() => setMobileOpen(false)} className="btn-secondary flex-1">
                  Log in
                </Link>
                <Link to="/signup" onClick={() => setMobileOpen(false)} className="btn-primary flex-1">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
