/**
 * Shared domain constants and pure helpers used by both Factory CRM and Customer Portal.
 * Kept aligned with backend/functions/src/lib/constants.js.
 */

export const DEFAULT_STAGES = [
  { id: 'stg-order-placed', name: 'Order Placed', description: 'Order specs, sizing & artwork confirmed', orderIndex: 0 },
  { id: 'stg-cutting', name: 'Cutting', description: 'Fabric layup and precision pattern cutting', orderIndex: 1 },
  { id: 'stg-printing', name: 'Printing', description: 'Sublimation, DTF, or screen printing', orderIndex: 2 },
  { id: 'stg-fusing', name: 'Fusing', description: 'Heat transfer & interlining fusing', orderIndex: 3 },
  { id: 'stg-sewing', name: 'Sewing', description: 'Panel assembly & flatlock stitching', orderIndex: 4 },
  { id: 'stg-finishing', name: 'Finishing', description: 'Thread trimming, labels & QC inspection', orderIndex: 5 },
  { id: 'stg-pressing', name: 'Pressing', description: 'Steam pressing & wrinkle removal', orderIndex: 6 },
  { id: 'stg-packaging', name: 'Packaging', description: 'Size sorting, polybagging & barcoding', orderIndex: 7 },
  { id: 'stg-dispatch', name: 'Dispatch', description: 'Carton sealing & carrier handover', orderIndex: 8 },
];

export const PRODUCT_TYPES = ['T-shirt', 'Tracks', 'Shorts', 'Jacket'];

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
  'Printing & Fusing',
  'Design & Printing',
  'Sewing & Finishing',
  'Packaging & Dispatch',
  'Management',
];

export const STAFF_SHIFTS = [
  'Morning (08:00 - 17:00)',
  'General (09:00 - 18:00)',
  'General (09:30 - 18:30)',
  'Evening (14:00 - 23:00)',
];

export const STAFF_STATUSES = ['Active', 'On Leave', 'Off Shift'];

export const AUTH_ROLES = ['admin', 'staff'];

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
