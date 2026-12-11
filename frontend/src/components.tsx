import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bell, BookOpen, ChevronDown, CircleHelp, ClipboardCheck, Clock3, FileBarChart2,
  FilePlus2, LayoutDashboard, LogOut, Menu, Search, Settings, Shield, UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { getClock, getNotifications, logout } from "./api";
import type { User } from "./types";
import type { ButtonHTMLAttributes, ReactNode } from "react";

const navItems: Array<{ to: string; label: string; icon: LucideIcon; roles?: string[] }> = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/fdrs", label: "FDR register", icon: BookOpen },
  { to: "/submit", label: "Register an FDR", icon: FilePlus2, roles: ["institution"] },
  { to: "/review", label: "Review queue", icon: ClipboardCheck, roles: ["officer", "admin"] },
  { to: "/reports", label: "FDR reports", icon: FileBarChart2 },
  { to: "/clock", label: "Simulated Clock", icon: Clock3, roles: ["admin"] },
];
const accountItems = [
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/profile", label: "My profile", icon: UserRound },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [unreadCount, setUnreadCount] = useState(0);
  const [simulatedDate, setSimulatedDate] = useState<string | null>(null);
  const [clockError, setClockError] = useState("");
  useEffect(() => {
    let active = true;
    void getNotifications()
      .then((items) => { if (active) setUnreadCount(items.filter((item) => !item.read).length); })
      .catch(() => { if (active) setUnreadCount(0); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void getClock()
      .then((clock) => { if (active) setSimulatedDate(clock.frozen_at); })
      .catch(() => { if (active) setClockError("Simulated clock status unavailable."); });
    return () => { active = false; };
  }, [location.pathname]);
  const visibleNav = navItems.filter((item) => !item.roles || item.roles.includes(user.role));
  const pageTitle = [...navItems, ...accountItems, { to: "/admin", label: "Administration", icon: Shield }]
    .find((item) => item.to === location.pathname)?.label || "Sanchay";

  function signOut() {
    logout();
    onSignOut();
    navigate("/login");
  }
  function navLink(item: { to: string; label: string; icon: LucideIcon }) {
    const Icon = item.icon;
    return (
      <NavLink key={item.to} to={item.to} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""}`}>
        <Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
      </NavLink>
    );
  }
  return (
    <div className="app-shell">
      <AnimatePresence>
        {menuOpen && <motion.button aria-label="Close navigation" className="mobile-backdrop" onClick={() => setMenuOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}
      </AnimatePresence>
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <Link to="/dashboard" className="brand-lockup" aria-label="Sanchay home">
          <div className="brand-seal"><span>S</span></div>
          <div><strong>SANCHAY</strong><small>FDR register</small></div>
        </Link>
        <div className="institution-tag"><span className="tag-dot" /> FIXED DEPOSIT REGISTER</div>
        <div className="nav-group">
          <p className="nav-heading">WORKSPACE</p>
          {visibleNav.map(navLink)}
        </div>
        <div className="nav-group">
          <p className="nav-heading">YOUR ACCOUNT</p>
          {accountItems.map(navLink)}
          {user.role === "admin" && navLink({ to: "/admin", label: "Administration", icon: Shield })}
        </div>
        <div className="sidebar-bottom">
        <div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><div><b>Academic prototype</b><p>Fictional demo data only</p></div></div>
        <div className="sidebar-footer"><span>The Alpha Crew · PSIT</span><span>Prototype</span></div>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><b>{pageTitle}</b></div>
          <div className="topbar-actions">
            <label className="global-search"><Search size={16} /><input placeholder="Search FDR register" aria-label="Search FDR register" onKeyDown={(e) => { if (e.key === "Enter") navigate(`/fdrs?q=${encodeURIComponent(e.currentTarget.value)}`); }} /></label>
            <Link to="/notifications" className="icon-button top-notifications" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}><Bell size={19} />{unreadCount > 0 && <i>{unreadCount}</i>}</Link>
            <div className="profile-menu-wrap">
              <button className="top-profile" onClick={() => setProfileOpen(!profileOpen)} aria-expanded={profileOpen}>
                <span className="avatar">{user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
                <span className="profile-info"><b>{user.name}</b><small>{roleLabel(user.role)}</small></span><ChevronDown size={15} />
              </button>
              {profileOpen && <div className="profile-dropdown"><Link to="/profile" onClick={() => setProfileOpen(false)}><UserRound size={15} /> Profile</Link><Link to="/settings" onClick={() => setProfileOpen(false)}><Settings size={15} /> Settings</Link><Link to="/notifications" onClick={() => setProfileOpen(false)}><Bell size={15} /> Notifications {unreadCount > 0 && <span className="unread-label">{unreadCount}</span>}</Link><button onClick={signOut}><LogOut size={15} /> Sign out</button></div>}
            </div>
          </div>
        </header>
        <main className="page-content">
          {simulatedDate && <div className="simulated-clock-banner" role="status"><Clock3 size={15} /> Simulated Clock active · System date {new Date(simulatedDate).toLocaleDateString()}</div>}
          {clockError && <div className="clock-status-warning" role="status">{clockError}</div>}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={location.pathname} initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? undefined : { opacity: 0, y: -4 }} transition={{ duration: reduceMotion ? 0 : 0.18 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
        <footer className="disclaimer-footer">Academic prototype by The Alpha Crew, PSIT Kanpur. Not an official AICTE system. Uses fictional data and simulated bank verification.</footer>
      </div>
    </div>
  );
}

export function roleLabel(role: string) {
  return role === "admin" ? "System Administrator" : role === "officer" ? "AICTE Regulation Bureau Officer" : "Institution user";
}

export function PageHeader({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-header"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="page-header-action">{action}</div>}</div>;
}

export function Button({ children, variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" | "danger" }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}

export function StatusPill({ status = "Submitted" }: { status?: string }) {
  const normalized = status.toLowerCase().replace(/[\s-]+/g, "_");
  return <span className={`status-pill status-${normalized}`}>{status}</span>;
}

export function EmptyState({ icon: Icon = BookOpen, title, detail, action }: { icon?: typeof BookOpen; title: string; detail: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={21} /></div><h3>{title}</h3><p>{detail}</p>{action}</div>;
}

export function LoadState({ error, retry }: { error: string; retry: () => void }) {
  return <div className="error-state"><div className="error-symbol">!</div><div><strong>We couldn’t load this information</strong><p>{error}</p><Button variant="secondary" onClick={retry}>Try again</Button></div></div>;
}

export function LoadingState({ label = "Loading your information…" }: { label?: string }) {
  return <div className="loading-state"><span className="spinner" />{label}</div>;
}

export function InlineNotice({ children, tone = "error" }: { children: ReactNode; tone?: "error" | "success" }) {
  return <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}
