/**
 * Shared domain constants and pure helpers used by both Factory CRM and Customer Portal.
 * Kept aligned with backend/functions/src/lib/constants.js.
 */

export const DEFAULT_STAGES = [
  { id: 'stg-order-paper', name: 'Order Paper', description: 'Order specs, sizing & artwork confirmed', orderIndex: 0 },
  { id: 'stg-cutting', name: 'Cutting', description: 'Fabric layup and precision pattern cutting', orderIndex: 1 },
  { id: 'stg-designing', name: 'Designing', description: 'Artwork layout and pattern designing', orderIndex: 2 },
  { id: 'stg-export', name: 'Export', description: 'Print file preparation and export', orderIndex: 3 },
  { id: 'stg-printing', name: 'Printing', description: 'Sublimation, DTF, or screen printing', orderIndex: 4 },
  { id: 'stg-fuzing', name: 'Fuzing', description: 'Heat transfer & interlining fuzing', orderIndex: 5 },
  { id: 'stg-shorting', name: 'Shorting', description: 'Panel sorting and batch shorting', orderIndex: 6 },
  { id: 'stg-on-machine', name: 'On Machine', description: 'Stitching and machine assembly', orderIndex: 7 },
  { id: 'stg-finishing', name: 'Finishing', description: 'Thread trimming, labels & QC inspection', orderIndex: 8 },
  { id: 'stg-iron', name: 'Iron', description: 'Steam ironing & pressing', orderIndex: 9 },
  { id: 'stg-packaging', name: 'Packaging', description: 'Size sorting, polybagging & barcoding', orderIndex: 10 },
  { id: 'stg-ready-for-despatch', name: 'Ready For Despatch', description: 'Packed and staged for carrier pickup', orderIndex: 11 },
  { id: 'stg-despatch', name: 'Despatch', description: 'Carton sealing & carrier handover', orderIndex: 12 },
];

export const STAGE_STATUSES = {
  PENDING: 'pending',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
};

export const STAGE_STATUS_LABELS = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
};

export const PRODUCT_TYPES = ['T-shirt', 'Tracks', 'Shorts', 'Jacket'];

export const ORDER_KINDS = ['standard', 'event'];

export const EVENT_MAX_TEAMS = 30;

export const GARMENT_SIZES = [
  '46', '44', '42', '40', '38', '36', '34', '32', '30', '28', '26', '24', '22', '20', '18',
];

export const CUTTING_TABLE_STATUSES = {
  AVAILABLE: 'Available',
  OCCUPIED: 'Occupied',
  PAUSED: 'Paused',
  MAINTENANCE: 'Maintenance',
};

export const CUTTING_PROGRESS_STATUSES = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  PAUSED: 'Paused',
  COMPLETED: 'Completed',
};

export const ORDER_PRIORITIES = ['Normal', 'High', 'Urgent'];

export const AUDIT_CATEGORIES = [
  'Orders',
  'Production',
  'Cutting Tables',
  'Customers',
  'Staff',
  'Workflow',
  'Settings',
];

export const CUSTOMER_SEGMENTS = [
  'Sports Academy',
  'Corporate Uniforms',
  'School Uniforms',
  'Event Apparel',
  'Athleisure',
  'Teamwear Distributor',
  'Apparel Partner',
];

export const STAFF_DEPARTMENTS = [
  'Cutting',
  'Billing',
  'Order',
  'Designing',
  'Production',
  'Management',
  'Accounts',
  'HRS',
];

export const STAFF_SHIFTS = [
  'Morning (08:00 - 17:00)',
  'General (09:00 - 18:00)',
  'General (09:30 - 18:30)',
  'Evening (14:00 - 23:00)',
];

export const STAFF_STATUSES = ['Active', 'On Leave', 'Off Shift'];

export const AUTH_ROLES = ['admin', 'staff'];

export const APPROVAL_SCOPE_MODES = ['assigned_stages', 'all'];

export const STAFF_MODULES = [
  { id: 'overview', label: 'Overview Dashboard' },
  { id: 'orders', label: 'Orders Directory' },
  { id: 'events', label: 'Events (Multi-Team Orders)' },
  { id: 'new-order', label: 'Create New Order' },
  { id: 'production', label: 'Production Board' },
  { id: 'collection-line', label: 'Cutting Queue' },
  { id: 'cutting-tables', label: 'Cutting Tables' },
  { id: 'order-history', label: 'Order History & Dispatch' },
  { id: 'reports', label: 'Reports' },
];

export const DEFAULT_STAFF_MODULES = [
  'overview',
  'orders',
  'events',
  'production',
  'collection-line',
  'cutting-tables',
  'order-history',
  'reports',
];

export const STAFF_PERMISSIONS = [
  { id: 'orders.view', label: 'View Orders & Events', group: 'Orders' },
  { id: 'orders.create', label: 'Create Orders & Events', group: 'Orders' },
  { id: 'orders.edit', label: 'Edit Order Details & Notes', group: 'Orders' },
  { id: 'orders.media_upload', label: 'Upload Order Images', group: 'Orders' },
  { id: 'orders.edit_booking', label: 'Edit Booking Info & Deadlines', group: 'Orders' },
  { id: 'production.view', label: 'View Production Board', group: 'Production' },
  { id: 'production.stage_status', label: 'Mark Stage In Progress / Done', group: 'Production' },
  { id: 'production.advance', label: 'Move Stage Forward (Allowed Stages)', group: 'Production' },
  { id: 'production.reverse', label: 'Move Stage Backward (Allowed Stages)', group: 'Production' },
  { id: 'production.reverse_any', label: 'Redo / Reverse Any Stage (All Domains)', group: 'Production' },
  { id: 'production.skip_stages', label: 'Skip Production Stages', group: 'Production' },
  { id: 'production.override', label: 'Full Production Override (Legacy)', group: 'Production' },
  { id: 'cutting.view', label: 'View Cutting Queue & Tables', group: 'Cutting' },
  { id: 'cutting.assign', label: 'Assign & Reassign Tables', group: 'Cutting' },
  { id: 'cutting.start', label: 'Start Cutting', group: 'Cutting' },
  { id: 'cutting.pause', label: 'Pause Cutting', group: 'Cutting' },
  { id: 'cutting.resume', label: 'Resume Cutting', group: 'Cutting' },
  { id: 'cutting.complete', label: 'Complete Cutting', group: 'Cutting' },
  { id: 'dispatch.view', label: 'View Dispatch & History', group: 'Dispatch' },
  { id: 'dispatch.complete', label: 'Mark Orders Dispatched', group: 'Dispatch' },
  { id: 'reports.view', label: 'View Reports', group: 'Reports' },
];

export const DEFAULT_STAFF_PERMISSIONS = [
  'orders.view',
  'production.view',
  'cutting.view',
  'dispatch.view',
  'reports.view',
];

export const ROLE_PRESETS = [
  {
    id: 'designer',
    label: 'Designer',
    department: 'Designing',
    jobTitle: 'Designer',
    description: 'View everything, upload design images, and move Designing / Export / Printing forward & backward.',
    modules: ['overview', 'orders', 'events', 'production', 'collection-line', 'cutting-tables', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-designing', 'stg-export', 'stg-printing'],
    permissions: [
      'orders.view',
      'orders.media_upload',
      'production.view',
      'production.stage_status',
      'production.advance',
      'production.reverse',
      'cutting.view',
      'dispatch.view',
      'reports.view',
    ],
  },
  {
    id: 'order_taker',
    label: 'Order Taker',
    department: 'Order',
    jobTitle: 'Order Coordinator',
    description: 'Create/manage orders & events, approve Order Paper, and redo/reverse approvals across all stages.',
    modules: ['overview', 'orders', 'events', 'new-order', 'production', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-order-paper'],
    permissions: [
      'orders.view',
      'orders.create',
      'orders.edit',
      'orders.media_upload',
      'production.view',
      'production.stage_status',
      'production.advance',
      'production.reverse',
      'production.reverse_any',
      'dispatch.view',
      'reports.view',
    ],
  },
  {
    id: 'cutting_master',
    label: 'Cutting Master',
    department: 'Cutting',
    jobTitle: 'Cutting Master',
    description: 'Manage Cutting Queue & Tables, and approve the Cutting stage.',
    modules: ['overview', 'orders', 'events', 'production', 'collection-line', 'cutting-tables', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-cutting'],
    permissions: [
      'orders.view',
      'production.view',
      'production.stage_status',
      'production.advance',
      'cutting.view',
      'cutting.assign',
      'cutting.start',
      'cutting.pause',
      'cutting.resume',
      'cutting.complete',
      'reports.view',
    ],
  },
  {
    id: 'production_lead',
    label: 'Production Floor Lead',
    department: 'Production',
    jobTitle: 'Production Lead',
    description: 'Approve Fuzing, Shorting, On Machine, Finishing, Iron & Packaging stages (forward only).',
    modules: ['overview', 'orders', 'events', 'production', 'collection-line', 'cutting-tables', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: [
      'stg-fuzing',
      'stg-shorting',
      'stg-on-machine',
      'stg-finishing',
      'stg-iron',
      'stg-packaging',
    ],
    permissions: [
      'orders.view',
      'production.view',
      'production.stage_status',
      'production.advance',
      'cutting.view',
      'dispatch.view',
      'reports.view',
    ],
  },
  {
    id: 'billing_dispatch',
    label: 'Billing & Dispatch',
    department: 'Billing',
    jobTitle: 'Billing & Dispatch Executive',
    description: 'Handle Ready For Despatch, Despatch, Order History & dispatch completion.',
    modules: ['overview', 'orders', 'events', 'production', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-ready-for-despatch', 'stg-despatch'],
    permissions: [
      'orders.view',
      'production.view',
      'production.stage_status',
      'production.advance',
      'dispatch.view',
      'dispatch.complete',
      'reports.view',
    ],
  },
  {
    id: 'viewer',
    label: 'View Only (Accounts / HRS)',
    department: 'Accounts',
    jobTitle: 'Executive',
    description: 'Read-only visibility across orders, events, production, dispatch history & reports.',
    modules: ['overview', 'orders', 'events', 'production', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: [],
    permissions: [
      'orders.view',
      'production.view',
      'dispatch.view',
      'reports.view',
    ],
  },
  {
    id: 'management_lead',
    label: 'Management (All Stages)',
    department: 'Management',
    jobTitle: 'Operations Manager',
    description: 'Full production floor visibility and forward control across all stages.',
    modules: [
      'overview',
      'orders',
      'events',
      'new-order',
      'production',
      'collection-line',
      'cutting-tables',
      'order-history',
      'reports',
    ],
    approvalScopeMode: 'all',
    approvedStageIds: [],
    permissions: [
      'orders.view',
      'orders.create',
      'orders.edit',
      'orders.media_upload',
      'orders.edit_booking',
      'production.view',
      'production.stage_status',
      'production.advance',
      'production.skip_stages',
      'cutting.view',
      'cutting.assign',
      'cutting.start',
      'cutting.pause',
      'cutting.resume',
      'cutting.complete',
      'dispatch.view',
      'dispatch.complete',
      'reports.view',
    ],
  },
];

export const DEFAULT_DEPARTMENT_TEMPLATES = {
  Cutting: {
    presetId: 'cutting_master',
    modules: ['overview', 'orders', 'events', 'production', 'collection-line', 'cutting-tables', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-cutting'],
    permissions: [
      'orders.view',
      'production.view',
      'production.stage_status',
      'production.advance',
      'cutting.view',
      'cutting.assign',
      'cutting.start',
      'cutting.pause',
      'cutting.resume',
      'cutting.complete',
      'reports.view',
    ],
  },
  Billing: {
    presetId: 'billing_dispatch',
    modules: ['overview', 'orders', 'events', 'production', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-ready-for-despatch', 'stg-despatch'],
    permissions: [
      'orders.view',
      'production.view',
      'production.stage_status',
      'production.advance',
      'dispatch.view',
      'dispatch.complete',
      'reports.view',
    ],
  },
  Order: {
    presetId: 'order_taker',
    modules: ['overview', 'orders', 'events', 'new-order', 'production', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-order-paper'],
    permissions: [
      'orders.view',
      'orders.create',
      'orders.edit',
      'orders.media_upload',
      'production.view',
      'production.stage_status',
      'production.advance',
      'production.reverse',
      'production.reverse_any',
      'dispatch.view',
      'reports.view',
    ],
  },
  Designing: {
    presetId: 'designer',
    modules: ['overview', 'orders', 'events', 'production', 'collection-line', 'cutting-tables', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-designing', 'stg-export', 'stg-printing'],
    permissions: [
      'orders.view',
      'orders.media_upload',
      'production.view',
      'production.stage_status',
      'production.advance',
      'production.reverse',
      'cutting.view',
      'dispatch.view',
      'reports.view',
    ],
  },
  Production: {
    presetId: 'production_lead',
    modules: ['overview', 'orders', 'events', 'production', 'collection-line', 'cutting-tables', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: [
      'stg-fuzing',
      'stg-shorting',
      'stg-on-machine',
      'stg-finishing',
      'stg-iron',
      'stg-packaging',
    ],
    permissions: [
      'orders.view',
      'production.view',
      'production.stage_status',
      'production.advance',
      'cutting.view',
      'dispatch.view',
      'reports.view',
    ],
  },
  Management: {
    presetId: 'management_lead',
    modules: [
      'overview',
      'orders',
      'events',
      'new-order',
      'production',
      'collection-line',
      'cutting-tables',
      'order-history',
      'reports',
    ],
    approvalScopeMode: 'all',
    approvedStageIds: [],
    permissions: [
      'orders.view',
      'orders.create',
      'orders.edit',
      'orders.media_upload',
      'orders.edit_booking',
      'production.view',
      'production.stage_status',
      'production.advance',
      'production.skip_stages',
      'cutting.view',
      'cutting.assign',
      'cutting.start',
      'cutting.pause',
      'cutting.resume',
      'cutting.complete',
      'dispatch.view',
      'dispatch.complete',
      'reports.view',
    ],
  },
  Accounts: {
    presetId: 'viewer',
    modules: ['overview', 'orders', 'events', 'production', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: [],
    permissions: ['orders.view', 'production.view', 'dispatch.view', 'reports.view'],
  },
  HRS: {
    presetId: 'viewer',
    modules: ['overview', 'orders', 'events', 'production', 'order-history', 'reports'],
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: [],
    permissions: ['orders.view', 'production.view', 'dispatch.view', 'reports.view'],
  },
};

export const MEDIA_LIMITS = {
  IMAGE_MAX_BYTES: 5 * 1024 * 1024,
  IMAGE_MIME_TYPES: ['image/png', 'image/jpeg', 'image/webp'],
  PDF_MAX_BYTES: 10 * 1024 * 1024,
  PDF_MIME_TYPES: ['application/pdf'],
};

export const ARCHIVE_START_YEAR = 2026;

export function computeSizeTotals(sizeGrid, sizes = GARMENT_SIZES) {
  const half = sizeGrid?.half || {};
  const full = sizeGrid?.full || {};
  const perSize = {};
  let grandTotal = 0;
  for (const sz of sizes) {
    const h = Number(half[sz]) || 0;
    const f = Number(full[sz]) || 0;
    const sum = h + f;
    perSize[sz] = sum;
    grandTotal += sum;
  }
  return { perSize, grandTotal };
}

export function normalizeIndianPhoneDigits(input = '') {
  const digits = String(input || '').replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(-10);
}

export function formatIndianPhoneDisplay(digitsOrString = '') {
  const digits = normalizeIndianPhoneDigits(digitsOrString);
  if (digits.length !== 10) return String(digitsOrString || '').trim();
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

export function toIndianE164Phone(digitsOrString = '') {
  const digits = normalizeIndianPhoneDigits(digitsOrString);
  if (!/^[6-9]\d{9}$/.test(digits) && !/^\d{10}$/.test(digits)) {
    return null;
  }
  return `+91${digits}`;
}
