import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
  Menu,
  Search,
  LogOut,
  X,
  Plus,
  MessageSquare,
  ChevronDown,
  PanelLeft,
} from 'lucide-react';
import { BrandLogo } from '../ui/BrandLogo';
import './AppShell.css';

function loadStorage(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

function saveStorage(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {
    // ignore storage errors
  }
}

export function AppShell({
  user,
  navItems,
  activePage,
  onNavigate,
  pageTitle,
  showSearch = true,
  onLogout,
  onNewOrder,
  showMessagesButton = false,
  unreadMessagesCount = 0,
  onOpenMessages,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [rail, setRail] = useState(() => loadStorage('athelit_sb_rail', '') === '1');
  const [sidebarTheme, setSidebarTheme] = useState(() => loadStorage('athelit_sb_theme', 'dark'));
  const [navFilter, setNavFilter] = useState('');
  const [collapsedSections, setCollapsedSections] = useState({});
  const [subOpen, setSubOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [tooltip, setTooltip] = useState({ text: '', left: 0, top: 0, visible: false });

  const searchInputRef = useRef(null);
  const popRef = useRef(null);
  const userBtnRef = useRef(null);
  const btnRefs = useRef({});
  const [indicator, setIndicator] = useState({ top: 0, left: 0, width: 0, height: 0, visible: false });

  // Build hierarchical nav: nest cutting-tables and workflow-stages under production when present
  const subChildIds = new Set(['cutting-tables', 'stages']);
  const prodChildren = navItems.filter((item) => subChildIds.has(item.id));
  const hasProdParent = navItems.some((item) => item.id === 'production');

  const isFiltering = Boolean(navFilter.trim());
  const filterLower = navFilter.trim().toLowerCase();

  // Auto-open sub-menu if activePage is one of the nested items
  useEffect(() => {
    if (subChildIds.has(activePage)) {
      setSubOpen(true);
    }
  }, [activePage]);

  // Measure active button for gliding pill
  const recalcIndicator = () => {
    const activeBtn = btnRefs.current[activePage];
    if (activeBtn && activeBtn.offsetParent !== null) {
      setIndicator({
        top: activeBtn.offsetTop,
        left: activeBtn.offsetLeft,
        width: activeBtn.offsetWidth,
        height: activeBtn.offsetHeight,
        visible: true,
      });
    } else {
      setIndicator((prev) => ({ ...prev, visible: false }));
    }
  };

  useLayoutEffect(() => {
    const id = requestAnimationFrame(recalcIndicator);
    const t = setTimeout(recalcIndicator, 220);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(t);
    };
  }, [activePage, navItems.length, mobileOpen, rail, subOpen, collapsedSections, navFilter]);

  useEffect(() => {
    const handleKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (rail) {
          setRail(false);
          saveStorage('athelit_sb_rail', '');
        }
        setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if (e.key === '[' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
        setRail((prev) => {
          const next = !prev;
          saveStorage('athelit_sb_rail', next ? '1' : '');
          return next;
        });
      } else if (e.key === 'Escape') {
        setPopoverOpen(false);
        setMobileOpen(false);
        if (navFilter) setNavFilter('');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [rail, navFilter]);

  useEffect(() => {
    if (!popoverOpen) return undefined;
    const handleClickOutside = (e) => {
      if (
        popRef.current &&
        !popRef.current.contains(e.target) &&
        userBtnRef.current &&
        !userBtnRef.current.contains(e.target)
      ) {
        setPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [popoverOpen]);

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
    if (navFilter) setNavFilter('');
  };

  const toggleSection = (section) => {
    setCollapsedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const toggleRail = () => {
    setRail((prev) => {
      const next = !prev;
      saveStorage('athelit_sb_rail', next ? '1' : '');
      if (next && navFilter) setNavFilter('');
      return next;
    });
  };

  const changeTheme = (t) => {
    setSidebarTheme(t);
    saveStorage('athelit_sb_theme', t);
  };

  const handleTipEnter = (e, text) => {
    if (!rail || !text) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltip({
      text,
      left: rect.right + 14,
      top: rect.top + rect.height / 2 - 17,
      visible: true,
    });
  };

  const handleTipLeave = () => {
    if (tooltip.visible) setTooltip((prev) => ({ ...prev, visible: false }));
  };

  // Group nav items by section (excluding nested children when Production parent exists)
  const groupedNav = navItems.reduce((acc, item) => {
    if (hasProdParent && subChildIds.has(item.id) && !isFiltering) return acc;
    if (isFiltering && !item.label.toLowerCase().includes(filterLower)) return acc;
    const sec = item.section || 'WORKSPACE';
    if (!acc[sec]) acc[sec] = [];
    acc[sec].push(item);
    return acc;
  }, {});

  const hasAnyVisible = Object.keys(groupedNav).length > 0;

  return (
    <div className="app-shell-root">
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

        <aside
          className={`app-sidebar ${rail ? 'app-sidebar--rail' : ''} ${
            mobileOpen ? 'app-sidebar--open' : ''
          }`}
          data-sidebar-theme={sidebarTheme}
          aria-label="Sidebar"
        >
          <div className="app-sidebar__head">
            <div className="app-sidebar__top">
              <div className="app-sidebar__logo-wrap">
                <div className="app-sidebar__logo-pill">
                  <BrandLogo variant={rail ? 'mark' : 'horizontal'} size="sm" />
                </div>
              </div>

              {mobileOpen ? (
                <button
                  type="button"
                  className="sb-ib"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation"
                >
                  <X size={18} />
                </button>
              ) : (
                <button
                  type="button"
                  className="sb-ib"
                  onClick={toggleRail}
                  aria-label="Collapse sidebar"
                  title="Collapse sidebar ( [ )"
                >
                  <PanelLeft size={18} />
                </button>
              )}
            </div>

            <p className="app-sidebar__tag sb-t">
              Be fearless <span>Factory CRM</span>
            </p>

            {showSearch && (
              <label
                className="sb-search"
                onClick={() => {
                  if (rail) {
                    setRail(false);
                    saveStorage('athelit_sb_rail', '');
                    setTimeout(() => searchInputRef.current?.focus(), 50);
                  }
                }}
                onMouseEnter={(e) => handleTipEnter(e, 'Search')}
                onMouseLeave={handleTipLeave}
              >
                <Search size={16} />
                <input
                  ref={searchInputRef}
                  value={navFilter}
                  onChange={(e) => setNavFilter(e.target.value)}
                  placeholder="Search"
                  aria-label="Search pages"
                  autoComplete="off"
                />
                <kbd>⌘K</kbd>
              </label>
            )}

            {user?.role === 'admin' && onNewOrder && (
              <button
                type="button"
                className="app-sidebar__new-btn"
                onClick={() => {
                  setMobileOpen(false);
                  onNewOrder();
                }}
                onMouseEnter={(e) => handleTipEnter(e, 'New order')}
                onMouseLeave={handleTipLeave}
              >
                <Plus size={17} />
                <span className="sb-t">New order</span>
              </button>
            )}
          </div>

          <nav className="app-sidebar__nav" aria-label="Primary navigation">
            <div
              className="nav-glide-indicator"
              aria-hidden="true"
              style={{
                transform: `translate(${indicator.left}px, ${indicator.top}px)`,
                width: `${indicator.width}px`,
                height: `${indicator.height}px`,
                opacity: indicator.visible ? 1 : 0,
              }}
            />

            {!hasAnyVisible ? (
              <p style={{ padding: '16px 12px', fontSize: 12.5, color: 'var(--sb-muted)' }}>
                No page matches. Try &ldquo;orders&rdquo; or &ldquo;staff&rdquo;.
              </p>
            ) : (
              Object.entries(groupedNav).map(([section, items]) => {
                const isShut = Boolean(collapsedSections[section]) && !rail && !isFiltering;
                return (
                  <React.Fragment key={section}>
                    <button
                      type="button"
                      className="nav-section-btn"
                      aria-expanded={!isShut}
                      onClick={() => toggleSection(section)}
                    >
                      <span>{section}</span>
                      <ChevronDown size={14} />
                    </button>

                    <div className={`sb-group ${isShut ? 'sb-group--shut' : ''}`}>
                      <div>
                        {items.map((item) => {
                          const Icon = item.icon;
                          const isActive = activePage === item.id;
                          const isProdParent =
                            item.id === 'production' && prodChildren.length > 0 && !isFiltering;

                          return (
                            <React.Fragment key={item.id}>
                              <button
                                ref={(el) => {
                                  btnRefs.current[item.id] = el;
                                }}
                                type="button"
                                className={`nav-item ${isActive ? 'nav-item--active' : ''}`}
                                aria-current={isActive ? 'page' : undefined}
                                aria-expanded={isProdParent ? subOpen : undefined}
                                onClick={() => {
                                  if (isProdParent) {
                                    const shouldOpen = !(isActive && subOpen);
                                    setSubOpen(shouldOpen);
                                  }
                                  handleNavClick(item.id);
                                }}
                                onMouseEnter={(e) => handleTipEnter(e, item.label)}
                                onMouseLeave={handleTipLeave}
                              >
                                <Icon size={17} />
                                <span className="sb-t">{item.label}</span>
                                {item.badge > 0 && (
                                  <span className="nav-item__badge">{item.badge}</span>
                                )}
                                {isProdParent && <ChevronDown className="nav-item__chev" size={14} />}
                              </button>

                              {isProdParent && (
                                <div className={`sb-sub ${!subOpen && !rail ? 'sb-sub--shut' : ''}`}>
                                  <div>
                                    {prodChildren.map((child) => {
                                      const ChildIcon = child.icon;
                                      const childActive = activePage === child.id;
                                      return (
                                        <button
                                          key={child.id}
                                          ref={(el) => {
                                            btnRefs.current[child.id] = el;
                                          }}
                                          type="button"
                                          className={`nav-item ${
                                            childActive ? 'nav-item--active' : ''
                                          }`}
                                          aria-current={childActive ? 'page' : undefined}
                                          onClick={() => handleNavClick(child.id)}
                                          onMouseEnter={(e) => handleTipEnter(e, child.label)}
                                          onMouseLeave={handleTipLeave}
                                        >
                                          <ChildIcon size={17} />
                                          <span className="sb-t">{child.label}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })
            )}
          </nav>

          <div className="app-sidebar__footer">
            <div
              className="sb-live"
              onMouseEnter={(e) => handleTipEnter(e, 'Live floor operations')}
              onMouseLeave={handleTipLeave}
            >
              <i className="sb-dot" />
              <span className="sb-t">Live floor operations</span>
            </div>

            {popoverOpen && (
              <div className="sb-pop" ref={popRef} role="dialog" aria-label="Account & theme">
                <div className="sb-seg" role="group" aria-label="Sidebar theme">
                  <button
                    type="button"
                    aria-pressed={sidebarTheme === 'light'}
                    onClick={() => changeTheme('light')}
                  >
                    Light
                  </button>
                  <button
                    type="button"
                    aria-pressed={sidebarTheme === 'dark'}
                    onClick={() => changeTheme('dark')}
                  >
                    Dark
                  </button>
                </div>
                <button
                  type="button"
                  className="nav-item"
                  onClick={() => {
                    setPopoverOpen(false);
                    onLogout?.();
                  }}
                >
                  <LogOut size={16} />
                  <span>Sign out</span>
                </button>
              </div>
            )}

            <button
              ref={userBtnRef}
              type="button"
              className="user-chip"
              aria-expanded={popoverOpen}
              onClick={() => setPopoverOpen((prev) => !prev)}
              onMouseEnter={(e) => handleTipEnter(e, user?.name || 'User')}
              onMouseLeave={handleTipLeave}
            >
              <span className="user-chip__avatar" aria-hidden="true">
                {initials}
              </span>
              <span className="user-chip__info sb-t">
                <div className="user-chip__name">{user?.name}</div>
                <div className="user-chip__role">
                  {user?.customerName || user?.title || roleLabel}
                </div>
              </span>
            </button>
          </div>
        </aside>

        {tooltip.visible && rail && (
          <div className="sb-tip" style={{ left: tooltip.left, top: tooltip.top }}>
            {tooltip.text}
          </div>
        )}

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
