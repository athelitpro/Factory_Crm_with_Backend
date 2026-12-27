import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Menu, Search, LogOut, X, Plus, MessageSquare } from 'lucide-react';
import { BrandLogo } from '../ui/BrandLogo';
import { Badge } from '../ui/Badge';
import './AppShell.css';

export function AppShell({
  user,
  navItems,
  activePage,
  onNavigate,
  pageTitle,
  searchQuery,
  onSearchChange,
  showSearch = true,
  onLogout,
  onNewOrder,
  showMessagesButton = false,
  unreadMessagesCount = 0,
  onOpenMessages,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const searchInputRef = useRef(null);
  const btnRefs = useRef({});
  const [indicator, setIndicator] = useState({ top: 0, height: 0, visible: false });

  useLayoutEffect(() => {
    const activeBtn = btnRefs.current[activePage];
    if (activeBtn) {
      setIndicator({
        top: activeBtn.offsetTop,
        height: activeBtn.offsetHeight,
        visible: true,
      });
    } else {
      setIndicator((prev) => ({ ...prev, visible: false }));
    }
  }, [activePage, navItems.length, mobileOpen]);

  useEffect(() => {
    const handleKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const roleLabel =
    user?.role === 'admin'
      ? 'Admin'
      : user?.role === 'staff'
      ? 'Factory Staff'
      : 'Customer Portal';

  const handleNavClick = (id) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  // Group nav items by section
  const groupedNav = navItems.reduce((acc, item) => {
    const sec = item.section || 'WORKSPACE';
    if (!acc[sec]) acc[sec] = [];
    acc[sec].push(item);
    return acc;
  }, {});

  return (
    <div className="app-shell-root">
      {/* Subtle pale-blue ambient background accents */}
      <div className="app-bg-orb app-bg-orb--1" aria-hidden="true" />
      <div className="app-bg-orb app-bg-orb--2" aria-hidden="true" />

      <div className="app-shell">
        {mobileOpen && (
          <div
            className="app-drawer-backdrop"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        )}

        <aside className={`app-sidebar ${mobileOpen ? 'app-sidebar--open' : ''}`}>
          <div className="app-sidebar__brand">
            <div className="app-sidebar__logo-box">
              <BrandLogo variant="horizontal" size="sm" />
              {mobileOpen && (
                <button
                  type="button"
                  className="ui-icon-btn"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            {user?.role === 'admin' && onNewOrder && (
              <button
                type="button"
                className="app-sidebar__new-btn"
                onClick={() => {
                  setMobileOpen(false);
                  onNewOrder();
                }}
              >
                <Plus size={16} />
                <span>New order</span>
              </button>
            )}

            {showSearch && (
              <button
                type="button"
                className="app-sidebar__search"
                onClick={() => {
                  setMobileOpen(false);
                  searchInputRef.current?.focus();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Search size={14} />
                  <span>Search</span>
                </span>
                <span className="kbd-chip">Ctrl K</span>
              </button>
            )}
          </div>

          <nav className="app-sidebar__nav" aria-label="Primary navigation">
            <div
              className="nav-glide-indicator"
              aria-hidden="true"
              style={{
                transform: `translateY(${indicator.top}px)`,
                height: `${indicator.height}px`,
                opacity: indicator.visible ? 1 : 0,
              }}
            />
            {Object.entries(groupedNav).map(([section, items]) => (
              <React.Fragment key={section}>
                <div className="nav-section-label">{section}</div>
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        btnRefs.current[item.id] = el;
                      }}
                      type="button"
                      className={`nav-item ${isActive ? 'nav-item--active' : ''}`}
                      onClick={() => handleNavClick(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                    >
                      <span className="nav-item__left">
                        <Icon size={17} />
                        <span>{item.label}</span>
                      </span>
                      {item.badge > 0 && <span className="nav-item__badge">{item.badge}</span>}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </nav>

          <div className="app-sidebar__footer">
            <div className="user-chip">
              <div className="user-chip__avatar" aria-hidden="true">
                {initials}
              </div>
              <div className="user-chip__info">
                <div className="user-chip__name">{user?.name}</div>
                <div className="user-chip__role">{user?.customerName || user?.title || roleLabel}</div>
              </div>
            </div>
            <button type="button" className="sidebar-logout-btn" onClick={onLogout}>
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        <div className="app-main">
          <header className="app-topbar">
            <div className="app-topbar__left">
              <button
                type="button"
                className="app-topbar__menu-btn"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu size={19} />
              </button>
              <div className="app-topbar__breadcrumb">
                <span>AthleitPRO</span>
                <span>/</span>
                <strong>{pageTitle}</strong>
              </div>
            </div>

            <div className="app-topbar__right">
              {showSearch && (
                <div className="topbar-search-pill">
                  <span className="topbar-search-pill__icon" aria-hidden="true">
                    <Search size={15} />
                  </span>
                  <input
                    ref={searchInputRef}
                    id="global-search"
                    type="text"
                    className="topbar-search-pill__input"
                    placeholder="Search party name, order no., or phone..."
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                  />
                  <span className="topbar-search-pill__kbd">Ctrl K</span>
                </div>
              )}

              {showMessagesButton && (
                <button
                  type="button"
                  className={`topbar-msg-btn ${
                    activePage === 'messages' ? 'topbar-msg-btn--active' : ''
                  }`}
                  onClick={onOpenMessages}
                  aria-label={`Customer Messages${
                    unreadMessagesCount > 0 ? ` (${unreadMessagesCount} unread)` : ''
                  }`}
                  title="Customer Messages"
                >
                  <MessageSquare size={17} />
                  {unreadMessagesCount > 0 && (
                    <span className="topbar-msg-btn__badge">
                      {unreadMessagesCount > 9 ? '9+' : unreadMessagesCount}
                    </span>
                  )}
                </button>
              )}

              <div className="topbar-profile-pill">
                <div className="topbar-profile-pill__avatar" aria-hidden="true">
                  {initials}
                </div>
                <div className="topbar-profile-pill__text">
                  <span className="topbar-profile-pill__name">{user?.name}</span>
                  <span className="topbar-profile-pill__role">{roleLabel}</span>
                </div>
              </div>
            </div>
          </header>

          <main className="app-content">{children}</main>
        </div>
      </div>
    </div>
  );
}
