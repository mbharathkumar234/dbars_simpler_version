import { useState, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  BusFront, Map, Vote, BarChart3, Globe, LogOut, Menu, X, Truck, User,
  Sparkles, Settings, Info, HelpCircle, UserCircle,
  ClipboardList, ChevronRight, Home, Navigation, Bot
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useLanguage, LANGUAGE_LABELS, type Language } from "../contexts/LanguageContext";
import { browserOnly } from "./InstallGuide";
import { ThemeToggle } from "./ThemeToggle";

import { MetroMapModal } from "./MetroMapModal";

export default function Navbar() {
  const { user, logout, isAdmin, isDepot, isAuthenticated } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const [theme, setTheme] = useState<"dark" | "light">(() => document.documentElement.classList.contains("dark") ? "dark" : "light");
  const [info, setInfo] = useState("");
  const menu = useRef<HTMLDialogElement>(null);
  const languages = useRef<HTMLDialogElement>(null);
  const [showMetroModal, setShowMetroModal] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { localStorage.setItem("bmtc-theme", JSON.stringify(next)); } catch { /* Session only */ }
    document.documentElement.classList.toggle("dark", next === "dark");
  };

  if (!isAuthenticated && location.pathname === "/") return null;

  const commuter = user?.role === "commuter";
  const navLinks = commuter ? [
    { to: "/dashboard", icon: <Home size={19} />, label: t("nav.home") },
    { to: "/predict", icon: <Map size={19} />, label: t("nav.predict") },
    { to: "/vote", icon: <Vote size={19} />, label: t("nav.vote") },
    { to: "/requests", icon: <ClipboardList size={19} />, label: t("vote.my_votes") },
  ] : isAuthenticated
    ? [
        { to: "/dashboard", icon: <Sparkles size={16} />, label: t("nav.home") },

        // Commuter-only links
        ...(!isAdmin && !isDepot ? [
          { to: "/vote", icon: <Vote size={16} />, label: t("nav.vote") },
          { to: "/predict", icon: <Map size={16} />, label: t("nav.predict") },
        ] : []),

        // Admin-only links — NO depot access
        ...(isAdmin ? [
          { to: "/admin", icon: <BarChart3 size={16} />, label: t("nav.admin") },
        ] : []),

        // Depot-only links — NO admin access
        ...(isDepot ? [
          { to: "/depot", icon: <Truck size={16} />, label: t("nav.depot") },
        ] : []),
      ]
    : [
        { to: "/vote", icon: <Vote size={16} />, label: t("nav.vote") },
        { to: "/login", icon: <User size={16} />, label: t("nav.login") },
        { to: "/register", icon: <Sparkles size={16} />, label: t("nav.register") },
      ];

  // Role label for the menu
  const roleLabel = isAdmin ? "Admin Portal" : isDepot ? "Depot Ops" : "Commuter Portal";
  const roleBadgeClass = isAdmin ? "admin" : isDepot ? "depot" : "commuter";

  // Helper: close and navigate
  const entryState = !isAuthenticated && location.state?.vote ? location.state : null;
  const go = (path: string) => { menu.current?.close(); navigate(path, { state: entryState }); };

  return (
    <>
    <header className="topbar">
      <Link to="/" className="brand" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', textDecoration: 'none' }}>
        <div className="brand-icon"><BusFront size={20} /></div>
        <div className="brand-text">
          <strong>DBARS</strong>
          <small>{t("landing.title_2")}</small>
        </div>
        {isAuthenticated && (
          <span className={`portal-badge ${roleBadgeClass}`} style={{ marginLeft: '0.25rem' }}>
            {roleLabel}
          </span>
        )}
      </Link>

      {/* Desktop nav */}
      <nav className="desktop-nav">
        {navLinks.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            state={entryState}
            aria-current={location.pathname === link.to ? "page" : undefined}
            className={location.pathname === link.to ? "nav-active" : ""}
          >
            {link.icon} <span>{link.label}</span>
          </Link>
        ))}


        <button className="icon-button" aria-label={t("ui.language")} aria-haspopup="dialog"
          onClick={e => {
            const bounds = e.currentTarget.getBoundingClientRect();
            const panel = languages.current!;
            panel.style.setProperty("--anchor", Math.max(10, innerWidth - bounds.right) + "px");
            panel.style.setProperty("--below", bounds.bottom + 8 + "px");
            panel.showModal();
          }} type="button">
          <Globe size={18} />
        </button>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />

        {isAuthenticated && (
          <button className="icon-button" onClick={logout} title={t("nav.logout")} type="button">
            <LogOut size={17} />
          </button>
        )}
      </nav>

      {/* Mobile hamburger */}
      <button className="mobile-menu-btn icon-button" aria-label="Navigation menu" aria-haspopup="dialog"
        onClick={() => menu.current?.showModal()} type="button"><Menu size={20} /></button>
    </header>
    <dialog onClose={() => setInfo("")} ref={menu} className="nav-sheet" aria-label="Navigation"
      onClick={event => { if (event.target === event.currentTarget) menu.current?.close(); }}>
          <div className="mobile-nav-container" onClick={(e) => e.stopPropagation()}>

            {/* Header */}
            <div className="mobile-nav-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div className="brand-icon" style={{ width: 32, height: 32, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--gradient-brand)' }}>
                  <BusFront size={16} color="white" />
                </div>
                <div>
                  <div className="brand-text"><strong>DBARS</strong><small>{t("landing.title_2")}</small></div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1 }}>
                    {user?.email || "Navigation Portal"}
                  </div>
                </div>
              </div>
              <button className="icon-button" aria-label="Close navigation" onClick={() => menu.current?.close()}><X size={18} /></button>
            </div>

            {/* ── Navigation Section ── */}
            <div style={{ marginTop: '1rem' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.4rem', padding: '0 2px' }}>
                Navigation
              </div>
              {browserOnly && (!user || user.role === "commuter") && (
                <button type="button" className="secondary-button" onClick={() => {
                  menu.current?.close();
                  window.dispatchEvent(new Event("dbars:install-help"));
                }}>{t("install.browser")}</button>
              )}
              {navLinks.map((link) => (
                <button
                  data-route={link.to}
                  key={link.to}
                  type="button"
                  onClick={() => go(link.to)}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    width: '100%', background: location.pathname === link.to ? 'var(--gradient-brand-subtle)' : 'none',
                    border: location.pathname === link.to ? '1px solid var(--brand)' : '1px solid transparent',
                    borderRadius: '10px', padding: '10px 12px', marginBottom: '2px', cursor: 'pointer',
                    color: location.pathname === link.to ? 'var(--brand-strong)' : 'var(--text)',
                    fontWeight: location.pathname === link.to ? 700 : 400, fontSize: '0.9rem',
                    textAlign: 'left', transition: 'background 0.15s'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ color: location.pathname === link.to ? 'var(--brand)' : 'var(--text-muted)' }}>{link.icon}</span>
                    {link.label}
                  </div>
                  <ChevronRight size={14} style={{ opacity: 0.4 }} />
                </button>
              ))}
            </div>

            {/* ── Account & Transport Services Section ── */}
            {isAuthenticated && (
              <div style={{ marginTop: '1rem', borderTop: '1px solid var(--line-subtle)', paddingTop: '1rem' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.4rem', padding: '0 2px' }}>
                  Account & Metro Map
                </div>
                {[
                  { icon: <Map size={16} style={{ color: 'var(--brand)' }} />, label: "Metro map", action: () => { menu.current?.close(); setShowMetroModal(true); } },
                  { icon: <UserCircle size={16} />, label: "Profile", action: () => go("/dashboard") },
                  { icon: <Settings size={16} />, label: "Settings", action: () => menu.current?.querySelector<HTMLButtonElement>(".preferences button")?.focus() },
                  { icon: <Info size={16} />, label: "About this project", action: () => setInfo(t("auth.vote_prompt")) },
                  { icon: <HelpCircle size={16} />, label: "Help & Support", action: () => setInfo(t("ui.reason") + " " + t("ui.retry") + " → " + t("nav.vote")) },
                ].map(({ icon, label, action }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={action}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      width: '100%', background: 'none', border: '1px solid transparent',
                      borderRadius: '10px', padding: '9px 12px', marginBottom: '2px', cursor: 'pointer',
                      color: 'var(--text)', fontSize: '0.88rem', textAlign: 'left'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{icon}</span>
                      {label}
                    </div>
                    <ChevronRight size={14} style={{ opacity: 0.3 }} />
                  </button>
                ))}
              </div>
            )}

            {info && <p className="menu-info" role="status">{info}</p>}
            {/* ── Footer: Language + Theme + Logout ── */}
            <div className="mobile-nav-footer" style={{ marginTop: '1rem', borderTop: '1px solid var(--line-subtle)', paddingTop: '1rem' }}>
              <div className="preferences">
                <button type="button" aria-haspopup="dialog" onClick={() => languages.current?.showModal()}>
                  <Globe size={18}/> {LANGUAGE_LABELS[lang]}
                </button>
                <ThemeToggle theme={theme} onToggle={toggleTheme} />
                {isAuthenticated && (
                  <button
                    onClick={() => { menu.current?.close(); logout(); }}
                    type="button"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '10px', background: 'rgba(244, 63, 94, 0.15)', color: '#f43f5e', border: '1px solid #f43f5e', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    <LogOut size={16} /> {t("nav.logout")}
                  </button>
                )}
              </div>
            </div>

          </div>
    </dialog>
    <dialog ref={languages} className="language-panel" aria-labelledby="language-title"
      onClick={event => { if (event.target === event.currentTarget) languages.current?.close(); }}>
      <div>
        <header><strong id="language-title">{t("ui.language")}</strong>
          <button type="button" aria-label="Close" onClick={() => languages.current?.close()}><X size={20}/></button>
        </header>
        {(Object.keys(LANGUAGE_LABELS) as Language[]).map(code =>
          <button key={code} type="button" lang={code} aria-pressed={lang === code}
            onClick={() => { setLang(code); languages.current?.close(); menu.current?.close(); }}>
            {LANGUAGE_LABELS[code]} {lang === code && <span aria-hidden="true">✓</span>}
          </button>
        )}
      </div>
    </dialog>
    <MetroMapModal isOpen={showMetroModal} onClose={() => setShowMetroModal(false)} />
    {commuter && (
      <nav className="commuter-tabs" aria-label="Commuter">
        {navLinks.map(({ to, label, icon }) => (
          <Link key={to} to={to} aria-current={location.pathname === to ? "page" : undefined}>
            {icon}<span>{label}</span>
          </Link>
        ))}
      </nav>
    )}
    </>
  );
}
