import { Activity, Award, BarChart3, Shield, Target } from 'lucide-react';
import { Link, NavLink, useLocation, useMatch } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const STATUS_LABELS = {
  checking: 'Checking API...',
  connected: 'API Connected',
  disconnected: 'API Disconnected',
};

export function AppLayout({ apiStatus, children }) {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const location = useLocation();
  const matchRoute = useMatch('/match/:matchId/*');
  const activeMatchId = matchRoute?.params?.matchId || 'demo';

  const navItems = [
    { to: `/match/${activeMatchId}`, label: 'Live', icon: Activity, end: true },
    { to: `/match/${activeMatchId}/scorecard`, label: 'Scorecard', icon: BarChart3 },
    { to: `/match/${activeMatchId}/predictions`, label: 'Predict', icon: Target },
    { to: `/match/${activeMatchId}/leaderboard`, label: 'Ranks', icon: Award },
  ];

  if (isAdmin) {
    navItems.push({ to: '/admin', label: 'Admin', icon: Shield });
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <Link to="/" className="brand">
            <span className="brand-mark">KL</span>
            <span>Krikbuzz Live</span>
          </Link>

          <nav className="desktop-nav" aria-label="Primary Navigation">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <item.icon size={15} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="header-actions">
            <span className={`status-pill ${apiStatus}`} aria-live="polite">
              <span className="status-dot" aria-hidden="true" />
              <span>{STATUS_LABELS[apiStatus] || 'Unknown'}</span>
            </span>

            {isAuthenticated ? (
              <>
                <span className="user-chip" data-testid="user-chip">
                  <span>{user.name}</span>
                  <span className="role-badge">{user.role}</span>
                </span>
                <button type="button" className="btn btn-sm" onClick={logout}>
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  state={{ from: location.pathname }}
                  className="btn btn-sm"
                >
                  Login
                </Link>
                <Link to="/signup" className="btn btn-primary btn-sm">
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="app-main">{children}</main>

      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `mobile-nav-link ${isActive ? 'active' : ''}`}
          >
            <item.icon size={18} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
