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

export const PRODUCT_TYPES = ['T-shirt', 'Tracks', 'Shorts', 'Jacket'];

export const ORDER_KINDS = ['standard', 'event'];

export const EVENT_MAX_TEAMS = 30;

export const DEFAULT_GARMENT_SIZES = [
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

export const STAFF_MODULE_IDS = [
  'overview',
  'orders',
  'events',
  'new-order',
  'production',
  'collection-line',
  'cutting-tables',
  'order-history',
  'reports',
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

export const STAFF_PERMISSION_IDS = [
  'orders.view',
  'orders.create',
  'orders.edit',
  'orders.media_upload',
  'orders.edit_booking',
  'production.view',
  'production.stage_status',
  'production.advance',
  'production.reverse',
  'production.reverse_any',
  'production.skip_stages',
  'production.override',
  'cutting.view',
  'cutting.assign',
  'cutting.start',
  'cutting.pause',
  'cutting.resume',
  'cutting.complete',
  'dispatch.view',
  'dispatch.complete',
  'reports.view',
];

export const DEFAULT_STAFF_PERMISSIONS = [
  'orders.view',
  'production.view',
  'cutting.view',
  'dispatch.view',
  'reports.view',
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
