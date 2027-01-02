/**
 * Strict whitelist of allowed fields on `customerOrders/{orderId}` (Decision D2).
 */
export const CUSTOMER_ORDER_ALLOWED_KEYS = [
  'id',
  'orderNumber',
  'customerId',
  'customerName',
  'title',
  'productType',
  'productTypes',
  'dueDate',
  'createdAt',
  'updatedAt',
  'stageId',
  'currentStageStatus',
  'stageHistory',
  'totalQty',
  'items',
  'customerNote',
  'status',
  'dispatchedAt',
  'orderKind',
  'teamCount',
  'teamNames',
];

function sanitizeStageHistoryForCustomer(stageHistory) {
  if (!Array.isArray(stageHistory)) return [];
  return stageHistory.map((entry) => ({
    stageId: String(entry?.stageId || ''),
    stageName: String(entry?.stageName || ''),
    completedAt: String(entry?.completedAt || ''),
  }));
}

function sanitizeItemsForCustomer(items, fallbackProductType = '') {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    sku: String(item?.sku || ''),
    name: String(item?.name || ''),
    productType: String(item?.productType || item?.category || fallbackProductType || ''),
    qty: Number(item?.qty) || 0,
    sizeGrid: item?.sizeGrid
      ? {
          half: item.sizeGrid.half || {},
          full: item.sizeGrid.full || {},
        }
      : null,
    specs: String(item?.specs || ''),
  }));
}

/**
 * Builds a strict, customer-safe projection document containing ONLY the 17 fields
 * allowed by Decision D2 / ARCHITECTURE.md Section 2.4.
 */
export function buildCustomerOrderProjection(order, status = 'active', dispatchedAt = null) {
  const productTypes = Array.isArray(order.productTypes) && order.productTypes.length > 0
    ? order.productTypes.map(String)
    : order.productType
    ? [String(order.productType)]
    : [];

  const base = {
    id: String(order.id || order.orderId),
    orderNumber: String(order.orderNumber || order.id || order.orderId),
    customerId: String(order.customerId),
    customerName: String(order.customerName || order.partyName || ''),
    title: String(order.title || ''),
    productType: String(order.productType || productTypes.join(' + ') || ''),
    productTypes,
    dueDate: String(order.dueDate || ''),
    createdAt: String(order.createdAt || (order.orderCreatedAt ? String(order.orderCreatedAt).slice(0, 10) : '')),
    updatedAt: String(order.updatedAt || dispatchedAt || new Date().toISOString()),
    stageId: String(order.stageId || (status === 'dispatched' ? 'stg-despatch' : '')),
    currentStageStatus:
      status === 'dispatched'
        ? 'completed'
        : String(order.currentStageStatus || 'pending'),
    stageHistory: sanitizeStageHistoryForCustomer(order.stageHistory),
    totalQty: Number(order.totalQty) || 0,
    items: sanitizeItemsForCustomer(order.items, order.productType),
    customerNote: String(order.customerNote || ''),
    status: status === 'dispatched' ? 'dispatched' : 'active',
    dispatchedAt: status === 'dispatched' ? String(dispatchedAt || order.dispatchedAt || '') : null,
  };

  if (order.orderKind === 'event') {
    const teams = Array.isArray(order.teams) ? order.teams : [];
    base.orderKind = 'event';
    base.teamCount = Number.isInteger(order.teamCount) ? order.teamCount : teams.length;
    base.teamNames = teams
      .map((t) => String(t?.name || '').trim())
      .filter(Boolean);
  }

  return base;
}
