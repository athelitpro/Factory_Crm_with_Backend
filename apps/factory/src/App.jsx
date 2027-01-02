import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  LayoutDashboard,
  ClipboardList,
  Factory,
  Users,
  UserCheck,
  MessageSquare,
  BarChart3,
  Settings,
  GitBranch,
  Scissors,
  Layers,
  History,
  ShieldCheck,
  AlertCircle,
  X,
  Trophy,
} from 'lucide-react';
import {
  ARCHIVE_START_YEAR,
  DEFAULT_STAGES,
  DEFAULT_STAFF_MODULES,
  DEFAULT_STAFF_PERMISSIONS,
  GARMENT_SIZES,
  STAFF_DEPARTMENTS,
  STAFF_MODULES,
  STAFF_PERMISSIONS,
} from '../../../shared/constants';
import { extractFirebaseErrorMessage, isFirebaseConfigured } from '../../../shared/firebase';
import { getCuttingStageId } from './services/crmRepository';
import {
  AUDIT_LOGS_PAGE_SIZE,
  factoryApi,
  fetchOlderAuditLogs,
  reauthenticateFactoryUser,
  refreshFactoryAuthToken,
  signOutFactory,
  subscribeArchivedOrders,
  subscribeFactoryAuth,
  subscribeFactoryWorkspace,
  subscribeOwnApprovals,
  subscribeOwnStaffProfile,
} from './services/firebaseRepository';
import { LoginPage } from './pages/LoginPage';
import { AppShell } from './components/layout/AppShell';
import { OverviewView } from './pages/OverviewView';
import { OrdersView } from './pages/OrdersView';
import { ProductionView } from './pages/ProductionView';
import { CollectionLineView } from './pages/CollectionLineView';
import { CuttingTablesView } from './pages/CuttingTablesView';
import { OrderHistoryView } from './pages/OrderHistoryView';
import { CustomersView } from './pages/CustomersView';
import { StaffView } from './pages/StaffView';
import { CustomerMessagesView } from './pages/CustomerMessagesView';
import { ReportsView } from './pages/ReportsView';
import { SettingsView } from './pages/SettingsView';
import { WorkflowStagesView } from './pages/WorkflowStagesView';
import { NewOrderView } from './pages/NewOrderView';
import { EventsView } from './pages/EventsView';
import { NewEventOrderView } from './pages/NewEventOrderView';
import { OrderDetailModal } from './components/orders/OrderDetailModal';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

const DEFAULT_FACTORY_SETTINGS = {
  factoryName: 'Athelitpro Garment Unit 01',
  unitCode: 'AP-MUM-01',
  dailyCapacityUnits: 1200,
  defaultLeadTimeDays: 7,
  qualityTargetPercent: 98.5,
  notifyOnStageDelay: true,
  customerPortalPublicTracking: true,
};

function mergeAuditPages(latestPage, existingLogs) {
  const seen = new Set();
  const merged = [];
  for (const item of latestPage) {
    if (!seen.has(item.auditId)) {
      seen.add(item.auditId);
      merged.push(item);
    }
  }
  for (const item of existingLogs) {
    if (!seen.has(item.auditId)) {
      seen.add(item.auditId);
      merged.push(item);
    }
  }
  return merged;
}

export function App() {
  const [user, setUser] = useState(null);
  const [staffProfile, setStaffProfile] = useState(null);
  const [staffProfileLoaded, setStaffProfileLoaded] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState('');
  const [actionError, setActionError] = useState('');

  const [activePage, setActivePage] = useState('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(null);

  const [stages, setStages] = useState(DEFAULT_STAGES);
  const [garmentSizes, setGarmentSizes] = useState(GARMENT_SIZES);
  const [staffDepartments, setStaffDepartments] = useState(STAFF_DEPARTMENTS);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [cuttingTables, setCuttingTables] = useState([]);
  const [customerMessages, setCustomerMessages] = useState([]);
  const [factorySettings, setFactorySettings] = useState(DEFAULT_FACTORY_SETTINGS);
  const [activityLog, setActivityLog] = useState([]);

  // Audit logs (admin-only, paginated) & Stage Approvals
  const [auditLogs, setAuditLogs] = useState([]);
  const [stageApprovals, setStageApprovals] = useState([]);
  const [ownApprovals, setOwnApprovals] = useState([]);
  const [hasMoreAuditLogs, setHasMoreAuditLogs] = useState(false);
  const [loadingMoreAudit, setLoadingMoreAudit] = useState(false);

  // Scoped Order History subscription
  const currentYear = Math.max(ARCHIVE_START_YEAR, new Date().getFullYear());
  const [archiveScope, setArchiveScope] = useState({
    year: currentYear,
    month: null,
    dateKey: null,
  });
  const [archivedOrders, setArchivedOrders] = useState([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState('');

  const loadedExtraAuditRef = useRef(false);

  const resetWorkspaceState = useCallback(() => {
    setStages(DEFAULT_STAGES);
    setGarmentSizes(GARMENT_SIZES);
    setStaffDepartments(STAFF_DEPARTMENTS);
    setOrders([]);
    setCustomers([]);
    setStaffList([]);
    setCuttingTables([]);
    setCustomerMessages([]);
    setFactorySettings(DEFAULT_FACTORY_SETTINGS);
    setActivityLog([]);
    setAuditLogs([]);
    setStageApprovals([]);
    setOwnApprovals([]);
    setHasMoreAuditLogs(false);
    setArchivedOrders([]);
    setWorkspaceError('');
    setActionError('');
    setArchiveError('');
    setStaffProfile(null);
    setStaffProfileLoaded(false);
    setSearchQuery('');
    setSelectedOrderId(null);
    loadedExtraAuditRef.current = false;
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = subscribeFactoryAuth(
      (authUser) => {
        setAuthError('');
        if (!authUser) {
          setUser(null);
          resetWorkspaceState();
          setWorkspaceLoading(false);
        } else {
          setUser((prev) => {
            if (!prev || prev.uid !== authUser.uid) {
              setActivePage('overview');
              setSearchQuery('');
              setSelectedOrderId(null);
            }
            return authUser;
          });
        }
        setAuthLoading(false);
      },
      (errMsg) => {
        setAuthError(errMsg);
        setAuthLoading(false);
      }
    );
    return () => unsub();
  }, [resetWorkspaceState]);

  // Real-time own staff profile subscription (reflects permission changes & deactivation immediately)
  useEffect(() => {
    if (user?.role !== 'staff' || !user?.staffId) {
      setStaffProfile(null);
      setStaffProfileLoaded(true);
      return undefined;
    }
    setStaffProfileLoaded(false);
    const unsub = subscribeOwnStaffProfile(
      user.staffId,
      (profile) => {
        if (!profile || profile.disabled === true) {
          setAuthError('Your staff account has been disabled by an administrator.');
          setStaffProfileLoaded(true);
          signOutFactory().catch(() => null);
          return;
        }
        setStaffProfile(profile);
        setStaffProfileLoaded(true);
      },
      (msg) => {
        setWorkspaceError(msg);
        setStaffProfileLoaded(true);
      }
    );
    return () => unsub();
  }, [user?.role, user?.staffId]);

  // Real-time own approvals subscription for Staff ("My Approvals" in Settings)
  useEffect(() => {
    if (user?.role !== 'staff' || !user?.staffId) {
      setOwnApprovals([]);
      return undefined;
    }
    const unsub = subscribeOwnApprovals(user.staffId, {
      onData: setOwnApprovals,
      onError: () => {},
    });
    return () => unsub();
  }, [user?.role, user?.staffId]);

  // Role-aware Firestore real-time listeners
  useEffect(() => {
    if (!user?.role) return undefined;

    setWorkspaceLoading(true);
    setWorkspaceError('');

    const unsub = subscribeFactoryWorkspace(user.role, {
      onStages: setStages,
      onOrders: setOrders,
      onCuttingTables: setCuttingTables,
      onActivityLog: setActivityLog,
      onFactorySettings: (data) =>
        setFactorySettings({ ...DEFAULT_FACTORY_SETTINGS, ...data }),
      onGarmentSizes: setGarmentSizes,
      onStaffDepartments: setStaffDepartments,
      onCustomers: setCustomers,
      onStaffList: setStaffList,
      onCustomerMessages: setCustomerMessages,
      onStageApprovals: setStageApprovals,
      onAuditLogs: (latestPage, hasMore) => {
        if (loadedExtraAuditRef.current) {
          setAuditLogs((prev) => mergeAuditPages(latestPage, prev));
        } else {
          setAuditLogs(latestPage);
          setHasMoreAuditLogs(hasMore);
        }
      },
      onReady: () => setWorkspaceLoading(false),
      onError: (msg) => {
        setWorkspaceError(msg);
        setWorkspaceLoading(false);
      },
    });

    return () => unsub();
  }, [user?.uid, user?.role]);

  // Year/month/day-scoped Order History listener
  useEffect(() => {
    if (!user?.role) return undefined;

    setArchiveLoading(true);
    setArchiveError('');
    const unsub = subscribeArchivedOrders(archiveScope, {
      onData: (docs) => {
        setArchivedOrders(docs);
        setArchiveLoading(false);
      },
      onError: (msg) => {
        setArchiveError(msg);
        setArchiveLoading(false);
      },
    });

    return () => unsub();
  }, [user?.uid, user?.role, archiveScope]);

  const handleLogin = (loggedInUser) => {
    setAuthError('');
    setUser(loggedInUser);
    setSearchQuery('');
    setSelectedOrderId(null);
    setActivePage('overview');
  };

  const handleLogout = async () => {
    try {
      await signOutFactory();
    } catch {
      // Ignore sign-out errors and clear UI session
    }
    setUser(null);
    resetWorkspaceState();
  };

  // Run direct button actions safely and surface errors cleanly
  const runAction = async (fn, fallbackMessage) => {
    setActionError('');
    try {
      return await fn();
    } catch (err) {
      const msg = extractFirebaseErrorMessage(err, fallbackMessage);
      setActionError(msg);
      throw new Error(msg);
    }
  };

  // Load older audit logs beyond the initial 200 entries
  const handleLoadMoreAuditLogs = async () => {
    if (loadingMoreAudit || !hasMoreAuditLogs || auditLogs.length === 0) return;
    const lastTimestamp = auditLogs[auditLogs.length - 1]?.timestamp;
    if (!lastTimestamp) return;
    setLoadingMoreAudit(true);
    setActionError('');
    try {
      const { items, hasMore } = await fetchOlderAuditLogs(
        lastTimestamp,
        AUDIT_LOGS_PAGE_SIZE
      );
      loadedExtraAuditRef.current = true;
      setAuditLogs((prev) => mergeAuditPages(prev, items));
      setHasMoreAuditLogs(hasMore);
    } catch (err) {
      setActionError(extractFirebaseErrorMessage(err, 'Failed to load older audit entries.'));
    } finally {
      setLoadingMoreAudit(false);
    }
  };

  // Order mutations
  const handleCreateOrder = async (payload, { deferNavigate = false, navigateTo = 'orders' } = {}) => {
    setActionError('');
    const result = await factoryApi.createOrder(payload);
    if (!deferNavigate) {
      setActivePage(navigateTo);
    }
    return result;
  };

  const handleUpdateOrder = async (orderId, patch) => {
    setActionError('');
    return factoryApi.updateOrder(orderId, patch);
  };

  const handleMoveOrderStage = async (orderId, targetStageId, customerNote, extra = {}) =>
    runAction(
      () => factoryApi.moveOrderStage(orderId, targetStageId, customerNote, extra),
      'Failed to move order stage.'
    );

  const handleDeleteOrder = async (orderId) => {
    setActionError('');
    return factoryApi.deleteOrder(orderId);
  };

  const handleMarkDispatched = async (orderId, pendingMedia) => {
    setActionError('');
    return factoryApi.markOrderDispatched(orderId, pendingMedia);
  };

  // Cutting table mutations
  const handleAssignCuttingTable = async (orderId, tableId) =>
    runAction(
      () => factoryApi.assignCuttingTable(orderId, tableId),
      'Failed to assign cutting table.'
    );

  const handleReassignCuttingTable = async (orderId, newTableId) =>
    runAction(
      () => factoryApi.reassignCuttingTable(orderId, newTableId),
      'Failed to reassign cutting table.'
    );

  const handleStartCutting = async (orderId) =>
    runAction(() => factoryApi.startCutting(orderId), 'Failed to start cutting.');

  const handlePauseCutting = async (orderId) =>
    runAction(() => factoryApi.pauseCutting(orderId), 'Failed to pause cutting.');

  const handleResumeCutting = async (orderId) =>
    runAction(() => factoryApi.resumeCutting(orderId), 'Failed to resume cutting.');

  const handleCompleteCutting = async (orderId) =>
    runAction(() => factoryApi.completeCutting(orderId), 'Failed to complete cutting.');

  // Admin Cutting Table settings
  const handleAddCuttingTable = async (name) => {
    setActionError('');
    return factoryApi.addCuttingTable(name);
  };

  const handleRenameCuttingTable = async (tableId, name) => {
    setActionError('');
    return factoryApi.renameCuttingTable(tableId, name);
  };

  const handleToggleCuttingTableActive = async (tableId, nextIsActive) =>
    runAction(
      () => factoryApi.toggleCuttingTableActive(tableId, nextIsActive),
      'Failed to update cutting table state.'
    );

  const handleSetCuttingTableStatus = async (tableId, nextStatus) =>
    runAction(
      () => factoryApi.setCuttingTableStatus(tableId, nextStatus),
      'Failed to update cutting table status.'
    );

  // Customers & Staff mutations (Admin)
  const handleAddCustomer = async (cust) => {
    setActionError('');
    return factoryApi.addCustomer(cust);
  };

  const handleUpdateCustomer = async (customerId, patch) =>
    runAction(
      () => factoryApi.updateCustomer(customerId, patch),
      'Failed to update customer account.'
    );

  const handleAddStaff = async (member) => {
    setActionError('');
    return factoryApi.createStaffAccount(member);
  };

  const handleUpdateStaff = async (staffId, patch) =>
    runAction(
      () => factoryApi.updateStaffAccount(staffId, patch),
      'Failed to update staff account.'
    );

  const handleResendStaffReset = async (staffId) =>
    runAction(
      () => factoryApi.resendStaffPasswordSetupEmail(staffId),
      'Failed to send password reset email.'
    );

  // Workflow Stage mutations (Admin)
  const handleAddStage = async (name, description) => {
    setActionError('');
    return factoryApi.addWorkflowStage(name, description);
  };

  const handleRenameStage = async (stageId, name, description) => {
    setActionError('');
    return factoryApi.renameWorkflowStage(stageId, name, description);
  };

  const handleMoveStageOrder = async (stageId, direction) =>
    runAction(
      () => factoryApi.moveWorkflowStageOrder(stageId, direction),
      'Failed to reorder workflow stages.'
    );

  const handleDeleteStage = async (stageId) => {
    setActionError('');
    return factoryApi.deleteWorkflowStage(stageId);
  };

  const handleResetStages = async () => {
    setActionError('');
    return factoryApi.resetWorkflowStages();
  };

  // Factory Settings & Sizes (Admin)
  const handleUpdateFactorySettings = async (patch) => {
    setActionError('');
    return factoryApi.updateFactorySettings(patch);
  };

  const handleUpdateSizes = async (nextSizes) => {
    setActionError('');
    return factoryApi.updateGarmentSizes(nextSizes);
  };

  const handleResetSizes = async () => {
    setActionError('');
    return factoryApi.updateGarmentSizes(GARMENT_SIZES);
  };

  const handleUpdateDepartments = async (nextDepartments) => {
    setActionError('');
    return factoryApi.updateStaffDepartments(nextDepartments);
  };

  const handleResetDepartments = async () => {
    setActionError('');
    return factoryApi.updateStaffDepartments(STAFF_DEPARTMENTS);
  };

  const handleUpdateDepartmentTemplate = async (payload) => {
    setActionError('');
    return factoryApi.updateDepartmentTemplate(payload);
  };

  const handleUpdateOwnProfile = async (payload) => {
    setActionError('');
    const { currentPassword, ...profilePayload } = payload || {};
    if (currentPassword) {
      await reauthenticateFactoryUser(currentPassword);
    }
    const result = await factoryApi.updateOwnProfile(profilePayload);
    await refreshFactoryAuthToken();
    setUser((prev) =>
      prev
        ? {
            ...prev,
            name: result?.name || profilePayload.name || prev.name,
            email: result?.email || profilePayload.email || prev.email,
          }
        : prev
    );
    return result;
  };

  // Customer Messages (Admin)
  const handleMarkMessageReviewed = async (messageId) =>
    factoryApi.markMessageReviewed(messageId);

  const handleSelectOrderById = (orderId) => {
    const found = orders.find((o) => o.id === orderId);
    if (found) {
      setSelectedOrderId(found.id);
    } else {
      setActivePage('order-history');
    }
  };

  const handleTriggerNewOrder = () => {
    setActivePage('new-order');
  };

  if (authLoading || (user && user.role === 'staff' && !staffProfileLoaded)) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          background: 'var(--color-bg-page)',
          color: 'var(--color-ink-secondary)',
          fontSize: 14,
          fontWeight: 600,
        }}
      >
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: '9999px',
            border: '3px solid var(--color-blue-border)',
            borderTopColor: 'var(--color-blue-primary)',
            animation: 'spin 0.8s linear infinite',
          }}
        />
        <span>Connecting to Athelitpro Workspace...</span>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onLogin={handleLogin}
        externalError={authError}
        firebaseConfigured={isFirebaseConfigured()}
      />
    );
  }

  const effectiveUser =
    user.role === 'admin'
      ? {
          ...user,
          modules: STAFF_MODULES.map((m) => m.id),
          permissions: STAFF_PERMISSIONS.map((p) => p.id),
          approvalScopeMode: 'all',
          approvedStageIds: [],
        }
      : {
          ...user,
          modules: Array.isArray(staffProfile?.modules) ? staffProfile.modules : [],
          permissions: Array.isArray(staffProfile?.permissions) ? staffProfile.permissions : [],
          approvalScopeMode:
            staffProfile?.approvalScopeMode === 'all' ||
            staffProfile?.approvalScopeMode === 'assigned_stages'
              ? staffProfile.approvalScopeMode
              : 'assigned_stages',
          approvedStageIds: Array.isArray(staffProfile?.approvedStageIds)
            ? staffProfile.approvedStageIds
            : [],
        };

  const myApprovals =
    effectiveUser.role === 'admin'
      ? stageApprovals.filter((a) => a.actorStaffId === effectiveUser.staffId)
      : ownApprovals;

  const hasModule = (modId) =>
    effectiveUser.role === 'admin' || effectiveUser.modules.includes(modId);
  const hasPermission = (perm) =>
    effectiveUser.role === 'admin' || effectiveUser.permissions.includes(perm);
  const canCreateOrder = hasModule('new-order') && hasPermission('orders.create');
  const canCreateEvent = hasModule('events') && hasPermission('orders.create');

  const attentionCount = orders.filter((o) => o.attentionFlag).length;
  const cuttingStageId = getCuttingStageId(stages);
  const collectionLineCount = orders.filter(
    (o) => o.stageId === cuttingStageId && !o.cuttingTableId
  ).length;
  const unreadMessagesCount = customerMessages.filter((m) => m.status === 'new').length;

  let navItems = [];
  if (effectiveUser.role === 'admin') {
    navItems = [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard, section: 'WORKSPACE', badge: attentionCount },
      { id: 'orders', label: 'Orders', icon: ClipboardList, section: 'PRODUCTION' },
      { id: 'events', label: 'Events', icon: Trophy, section: 'PRODUCTION' },
      { id: 'collection-line', label: 'Collection Line', icon: Layers, section: 'PRODUCTION', badge: collectionLineCount },
      { id: 'cutting-tables', label: 'Cutting Tables', icon: Scissors, section: 'PRODUCTION' },
      { id: 'production', label: 'Production', icon: Factory, section: 'PRODUCTION' },
      { id: 'stages', label: 'Workflow Stages', icon: GitBranch, section: 'PRODUCTION' },
      { id: 'order-history', label: 'Order History', icon: History, section: 'RECORDS' },
      { id: 'customers', label: 'Customers', icon: Users, section: 'PEOPLE' },
      { id: 'staff', label: 'Staff', icon: UserCheck, section: 'PEOPLE' },
      { id: 'reports', label: 'Reports', icon: BarChart3, section: 'INSIGHTS' },
      { id: 'settings', label: 'Settings', icon: Settings, section: 'INSIGHTS' },
    ];
  } else if (effectiveUser.role === 'staff') {
    const navPermById = {
      orders: 'orders.view',
      events: 'orders.view',
      'collection-line': 'cutting.view',
      'cutting-tables': 'cutting.view',
      production: 'production.view',
      'order-history': 'dispatch.view',
      reports: 'reports.view',
    };
    const staffNavPool = [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard, section: 'WORKSPACE', badge: attentionCount },
      { id: 'orders', label: 'Orders', icon: ClipboardList, section: 'PRODUCTION' },
      { id: 'events', label: 'Events', icon: Trophy, section: 'PRODUCTION' },
      { id: 'collection-line', label: 'Collection Line', icon: Layers, section: 'PRODUCTION', badge: collectionLineCount },
      { id: 'cutting-tables', label: 'Cutting Tables', icon: Scissors, section: 'PRODUCTION' },
      { id: 'production', label: 'Production', icon: Factory, section: 'PRODUCTION' },
      { id: 'order-history', label: 'Order History', icon: History, section: 'RECORDS' },
      { id: 'reports', label: 'Reports', icon: BarChart3, section: 'INSIGHTS' },
    ].filter(
      (item) =>
        hasModule(item.id) &&
        (!navPermById[item.id] || hasPermission(navPermById[item.id]))
    );
    navItems = [
      ...staffNavPool,
      { id: 'settings', label: 'Settings', icon: Settings, section: 'ACCOUNT' },
    ];
  }

  const currentNav =
    activePage === 'new-order' && canCreateOrder
      ? { id: 'new-order', label: 'New order' }
      : activePage === 'new-event' && canCreateEvent
      ? { id: 'new-event', label: 'New Event Order' }
      : activePage === 'messages' && effectiveUser.role === 'admin'
      ? { id: 'messages', label: 'Customer Messages' }
      : navItems.find((n) => n.id === activePage) || navItems[0];
  const selectedOrder = orders.find((o) => o.id === selectedOrderId) || null;

  const allowedNavIds = new Set(navItems.map((n) => n.id));
  if (canCreateOrder) allowedNavIds.add('new-order');
  if (canCreateEvent) allowedNavIds.add('new-event');
  if (effectiveUser.role === 'admin') allowedNavIds.add('messages');
  const canNavigateTo = (pageId) => allowedNavIds.has(pageId);
  const safeNavigate = (pageId) => {
    if (!canNavigateTo(pageId)) return;
    setActionError('');
    setActivePage(pageId);
  };

  return (
    <AppShell
      user={effectiveUser}
      navItems={navItems}
      activePage={currentNav.id}
      onNavigate={(page) => {
        setActionError('');
        setActivePage(page);
      }}
      pageTitle={currentNav.label}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      showSearch={
        currentNav.id !== 'settings' &&
        currentNav.id !== 'reports' &&
        currentNav.id !== 'new-order' &&
        currentNav.id !== 'new-event' &&
        currentNav.id !== 'stages'
      }
      onLogout={handleLogout}
      onNewOrder={canCreateOrder ? handleTriggerNewOrder : undefined}
      showMessagesButton={effectiveUser.role === 'admin'}
      unreadMessagesCount={unreadMessagesCount}
      onOpenMessages={() => {
        setActionError('');
        setActivePage('messages');
      }}
    >
      {workspaceError && (
        <div className="ui-alert ui-alert--error" role="alert" style={{ marginBottom: 14 }}>
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{workspaceError}</span>
        </div>
      )}

      {actionError && (
        <div
          className="ui-alert ui-alert--error"
          role="alert"
          style={{
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={17} style={{ flexShrink: 0 }} />
            <span>{actionError}</span>
          </span>
          <button
            type="button"
            className="ui-icon-btn"
            onClick={() => setActionError('')}
            aria-label="Dismiss error"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {workspaceLoading && orders.length === 0 ? (
        <div
          style={{
            padding: '56px 20px',
            textAlign: 'center',
            color: 'var(--color-ink-secondary)',
            fontSize: 14,
            fontWeight: 500,
          }}
        >
          Syncing live factory workspace...
        </div>
      ) : (
        <ErrorBoundary key={currentNav.id} onReset={() => setActivePage('overview')}>
        <div key={currentNav.id} className="page-transition">
          {currentNav.id === 'new-order' && canCreateOrder && (
            <NewOrderView
              orders={orders}
              customers={customers}
              staffList={staffList}
              stages={stages}
              garmentSizes={garmentSizes}
              factorySettings={factorySettings}
              onCreateOrder={handleCreateOrder}
              onAttachOrderImages={(orderId, images) =>
                handleUpdateOrder(orderId, {
                  images,
                  designImage: images[0]?.url || null,
                  designImageName: images[0]?.label || null,
                })
              }
              onCompleteOrderNavigation={() => setActivePage('orders')}
              onCancel={() => setActivePage('orders')}
            />
          )}

          {currentNav.id === 'new-event' && canCreateEvent && (
            <NewEventOrderView
              orders={orders}
              customers={customers}
              staffList={staffList}
              stages={stages}
              garmentSizes={garmentSizes}
              factorySettings={factorySettings}
              onCreateOrder={handleCreateOrder}
              onCancel={() => setActivePage('events')}
            />
          )}

          {currentNav.id === 'events' && (
            <EventsView
              orders={orders}
              stages={stages}
              customers={customers}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onNewEventPage={canCreateEvent ? () => setActivePage('new-event') : undefined}
            />
          )}

          {currentNav.id === 'overview' && (
            <OverviewView
              user={effectiveUser}
              orders={orders}
              stages={stages}
              customers={customers}
              staffList={staffList}
              factorySettings={factorySettings}
              activityLog={activityLog}
              searchQuery={searchQuery}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onNavigate={safeNavigate}
              canNavigateTo={canNavigateTo}
              onNewOrder={canCreateOrder ? handleTriggerNewOrder : undefined}
            />
          )}

          {currentNav.id === 'orders' && (
            <OrdersView
              user={effectiveUser}
              orders={orders}
              stages={stages}
              customers={customers}
              staffList={staffList}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onNewOrderPage={canCreateOrder ? handleTriggerNewOrder : undefined}
            />
          )}

          {currentNav.id === 'collection-line' && (
            <CollectionLineView
              orders={orders}
              stages={stages}
              customers={customers}
              cuttingTables={cuttingTables}
              userRole={effectiveUser.role}
              permissions={effectiveUser.permissions}
              approvalScopeMode={effectiveUser.approvalScopeMode}
              approvedStageIds={effectiveUser.approvedStageIds}
              searchQuery={searchQuery}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onAssignTable={handleAssignCuttingTable}
              onNavigate={safeNavigate}
              canNavigateTo={canNavigateTo}
            />
          )}

          {currentNav.id === 'cutting-tables' && (
            <CuttingTablesView
              cuttingTables={cuttingTables}
              orders={orders}
              stages={stages}
              customers={customers}
              userRole={effectiveUser.role}
              permissions={effectiveUser.permissions}
              approvalScopeMode={effectiveUser.approvalScopeMode}
              approvedStageIds={effectiveUser.approvedStageIds}
              searchQuery={searchQuery}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onStartCutting={handleStartCutting}
              onPauseCutting={handlePauseCutting}
              onResumeCutting={handleResumeCutting}
              onCompleteCutting={handleCompleteCutting}
              onReassignTable={handleReassignCuttingTable}
              onNavigate={safeNavigate}
              canNavigateTo={canNavigateTo}
            />
          )}

          {currentNav.id === 'production' && (
            <ProductionView
              user={effectiveUser}
              orders={orders}
              stages={stages}
              customers={customers}
              staffList={staffList}
              cuttingTables={cuttingTables}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onNewOrderPage={canCreateOrder ? handleTriggerNewOrder : undefined}
            />
          )}

          {currentNav.id === 'order-history' && (
            <OrderHistoryView
              archivedOrders={archivedOrders}
              customers={customers}
              garmentSizes={garmentSizes}
              globalSearchQuery={searchQuery}
              loading={archiveLoading}
              error={archiveError}
              onScopeChange={setArchiveScope}
            />
          )}

          {currentNav.id === 'customers' && user.role === 'admin' && (
            <CustomersView
              customers={customers}
              orders={orders}
              stages={stages}
              searchQuery={searchQuery}
              onAddCustomer={handleAddCustomer}
              onUpdateCustomer={handleUpdateCustomer}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onNewOrder={handleTriggerNewOrder}
            />
          )}

          {currentNav.id === 'messages' && user.role === 'admin' && (
            <CustomerMessagesView
              messages={customerMessages}
              globalSearchQuery={searchQuery}
              onMarkReviewed={handleMarkMessageReviewed}
              onSelectOrderById={handleSelectOrderById}
            />
          )}

          {currentNav.id === 'staff' && effectiveUser.role === 'admin' && (
            <StaffView
              staffList={staffList}
              staffDepartments={staffDepartments}
              departmentTemplates={factorySettings?.departmentTemplates || {}}
              stageApprovals={stageApprovals}
              auditLogs={auditLogs}
              currentUser={effectiveUser}
              orders={orders}
              stages={stages}
              searchQuery={searchQuery}
              onAddStaff={handleAddStaff}
              onUpdateStaff={handleUpdateStaff}
              onUpdateDepartmentTemplate={handleUpdateDepartmentTemplate}
              onResendPasswordReset={handleResendStaffReset}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onSelectOrderById={handleSelectOrderById}
            />
          )}

          {currentNav.id === 'reports' && hasModule('reports') && hasPermission('reports.view') && (
            <ReportsView
              orders={orders}
              archivedOrders={archivedOrders}
              stages={stages}
              customers={customers}
              staffList={staffList}
              cuttingTables={cuttingTables}
              factorySettings={factorySettings}
              onSelectOrder={(o) => setSelectedOrderId(o.id)}
              onNavigate={safeNavigate}
            />
          )}

          {currentNav.id === 'stages' && user.role === 'admin' && (
            <WorkflowStagesView
              stages={stages}
              orders={orders}
              onAddStage={handleAddStage}
              onRenameStage={handleRenameStage}
              onDeleteStage={handleDeleteStage}
              onMoveStageOrder={handleMoveStageOrder}
              onResetStages={handleResetStages}
            />
          )}

          {currentNav.id === 'settings' && (
            <SettingsView
              user={user}
              factorySettings={factorySettings}
              garmentSizes={garmentSizes}
              staffDepartments={staffDepartments}
              cuttingTables={cuttingTables}
              auditLogs={auditLogs}
              myApprovals={myApprovals}
              staffList={staffList}
              globalSearchQuery={searchQuery}
              hasMoreAuditLogs={hasMoreAuditLogs}
              loadingMoreAudit={loadingMoreAudit}
              onLoadMoreAuditLogs={handleLoadMoreAuditLogs}
              onSelectOrderById={handleSelectOrderById}
              onUpdateAccountProfile={handleUpdateOwnProfile}
              onUpdateFactorySettings={handleUpdateFactorySettings}
              onUpdateSizes={handleUpdateSizes}
              onResetSizes={handleResetSizes}
              onUpdateDepartments={handleUpdateDepartments}
              onResetDepartments={handleResetDepartments}
              onAddCuttingTable={handleAddCuttingTable}
              onRenameCuttingTable={handleRenameCuttingTable}
            />
          )}

          <OrderDetailModal
            order={selectedOrder}
            stages={stages}
            staffList={staffList}
            garmentSizes={garmentSizes}
            cuttingTables={cuttingTables}
            orders={orders}
            userRole={effectiveUser.role}
            permissions={effectiveUser.permissions}
            approvalScopeMode={effectiveUser.approvalScopeMode}
            approvedStageIds={effectiveUser.approvedStageIds}
            onClose={() => setSelectedOrderId(null)}
            onUpdateOrder={handleUpdateOrder}
            onMoveOrderStage={handleMoveOrderStage}
            onDeleteOrder={handleDeleteOrder}
            onAssignCuttingTable={handleAssignCuttingTable}
            onReassignCuttingTable={handleReassignCuttingTable}
            onStartCutting={handleStartCutting}
            onPauseCutting={handlePauseCutting}
            onResumeCutting={handleResumeCutting}
            onCompleteCutting={handleCompleteCutting}
            onMarkDispatched={handleMarkDispatched}
          />
        </div>
        </ErrorBoundary>
      )}
    </AppShell>
  );
}

export default App;
