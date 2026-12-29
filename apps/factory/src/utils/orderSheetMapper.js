import { safeMediaUrl } from '../services/crmRepository.js';

const TEMPLATE_SIZES = [
  '46', '44', '42', '40', '38', '36', '34', '32', '30', '28', '26', '24', '22', '20', '18',
];
const TEMPLATE_SIZE_SET = new Set(TEMPLATE_SIZES);

/**
 * Formats an ISO date string (YYYY-MM-DD) as DD/MM/YYYY without timezone shifts.
 */
export function formatOrderSheetDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '';
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function isLowerProductType(productType = '') {
  const norm = String(productType).trim().toLowerCase();
  return norm === 'tracks' || norm === 'shorts';
}

function accumulateSizeMap(targetMap, sourceMap, outsideSizes) {
  if (!sourceMap || typeof sourceMap !== 'object') return;
  for (const [rawSize, rawQty] of Object.entries(sourceMap)) {
    const qty = Number(rawQty) || 0;
    if (qty <= 0) continue;
    const sizeKey = String(rawSize).trim();
    if (TEMPLATE_SIZE_SET.has(sizeKey)) {
      targetMap[sizeKey] = (targetMap[sizeKey] || 0) + qty;
    } else {
      outsideSizes.set(sizeKey, (outsideSizes.get(sizeKey) || 0) + qty);
    }
  }
}

/**
 * Maps a saved CRM order into flat keys for order-sheet-template.html fillOrder(data).
 * Missing/pen-and-paper fields stay blank (''). Never silently drops data — returns warnings.
 */
export function mapOrderToSheetData(order) {
  if (!order || typeof order !== 'object') {
    return { data: {}, warnings: [] };
  }

  const warnings = [];
  const outsideSizes = new Map();

  const upperHalf = {};
  const upperFull = {};
  const lowerWaist = {};
  const lowerTshirt = {};

  if (Array.isArray(order.garmentItems) && order.garmentItems.length > 0) {
    order.garmentItems.forEach((g) => {
      const grid = g?.sizeGrid || {};
      if (isLowerProductType(g?.productType)) {
        accumulateSizeMap(lowerWaist, grid.half, outsideSizes);
        accumulateSizeMap(lowerTshirt, grid.full, outsideSizes);
      } else {
        accumulateSizeMap(upperHalf, grid.half, outsideSizes);
        accumulateSizeMap(upperFull, grid.full, outsideSizes);
      }
    });
  } else if (order.sizeGrid && typeof order.sizeGrid === 'object') {
    if (isLowerProductType(order.productType)) {
      accumulateSizeMap(lowerWaist, order.sizeGrid.half, outsideSizes);
      accumulateSizeMap(lowerTshirt, order.sizeGrid.full, outsideSizes);
    } else {
      accumulateSizeMap(upperHalf, order.sizeGrid.half, outsideSizes);
      accumulateSizeMap(upperFull, order.sizeGrid.full, outsideSizes);
    }
  }

  const data = {
    // Confirmed CRM header fields
    serial: order.serial ? String(order.serial) : '',
    orderNo: String(order.orderNumber || order.id || ''),
    billNo: String(order.billNo || ''),
    label: String(order.label || ''),
    designer: String(order.designer || ''),
    placedBy: String(order.orderPlacedBy || ''),
    name: String(order.customerName || ''),
    ourSrc: String(order.ourSrc || ''),
    cuttingMaster: String(order.cuttingMaster || ''),
    partyDate: formatOrderSheetDate(order.partyBookingDate),
    partyTime: String(order.partyBookingTime || ''),
    factoryDate: formatOrderSheetDate(order.factoryBookingDate),
    factoryTime: String(order.factoryBookingTime || ''),
    deliveryDate: formatOrderSheetDate(order.dueDate),

    // Pen-and-paper specs (left blank unless explicitly stored)
    fabric: String(order.orderSpecs?.fabric || ''),
    collar: String(order.orderSpecs?.collar || ''),
    sleeve: String(order.orderSpecs?.sleeve || ''),
    bottom: String(order.orderSpecs?.bottom || ''),
    front: String(order.orderSpecs?.front || ''),
    back: String(order.orderSpecs?.back || ''),
    packing: String(order.orderSpecs?.packing || ''),
    button: String(order.orderSpecs?.button || ''),
    frontNote: String(order.orderSpecs?.frontNote || ''),
    backNote: String(order.orderSpecs?.backNote || ''),
    trackFabric1: String(order.orderSpecs?.trackFabric1 || ''),
    trackFabric2: String(order.orderSpecs?.trackFabric2 || ''),
    upperPhotoUrl: safeMediaUrl(order.orderSheetPhotos?.upper?.url) || '',
    lowerPhotoUrl: safeMediaUrl(order.orderSheetPhotos?.lower?.url) || '',
    teams: [],
  };

  let sheetGrandTotal = 0;
  let upperHalfTotal = 0;
  let upperFullTotal = 0;
  let lowerWaistTotal = 0;
  let lowerTshirtTotal = 0;

  for (const sz of TEMPLATE_SIZES) {
    const uh = upperHalf[sz] || 0;
    const uf = upperFull[sz] || 0;
    const ut = uh + uf;
    if (uh > 0) {
      data[`upper.half.${sz}`] = uh;
      upperHalfTotal += uh;
    }
    if (uf > 0) {
      data[`upper.full.${sz}`] = uf;
      upperFullTotal += uf;
    }
    if (ut > 0) {
      data[`upper.total.${sz}`] = ut;
      sheetGrandTotal += ut;
    }

    const lw = lowerWaist[sz] || 0;
    const lt = lowerTshirt[sz] || 0;
    const ltot = lw + lt;
    if (lw > 0) {
      data[`lower.waist.${sz}`] = lw;
      lowerWaistTotal += lw;
    }
    if (lt > 0) {
      data[`lower.tshirt.${sz}`] = lt;
      lowerTshirtTotal += lt;
    }
    if (ltot > 0) {
      data[`lower.total.${sz}`] = ltot;
      sheetGrandTotal += ltot;
    }
  }

  const upperTotal = upperHalfTotal + upperFullTotal;
  if (upperHalfTotal > 0) data['upper.half.total'] = upperHalfTotal;
  if (upperFullTotal > 0) data['upper.full.total'] = upperFullTotal;
  if (upperTotal > 0) data['upper.total.total'] = upperTotal;

  const lowerTotal = lowerWaistTotal + lowerTshirtTotal;
  if (lowerWaistTotal > 0) data['lower.waist.total'] = lowerWaistTotal;
  if (lowerTshirtTotal > 0) data['lower.tshirt.total'] = lowerTshirtTotal;
  if (lowerTotal > 0) data['lower.total.total'] = lowerTotal;

  const orderTotalQty = Number(order.totalQty) || 0;
  const resolvedGrandTotal = orderTotalQty > 0 ? orderTotalQty : sheetGrandTotal;
  data.grandTotal = resolvedGrandTotal > 0 ? resolvedGrandTotal : '';

  if (outsideSizes.size > 0) {
    const list = Array.from(outsideSizes.entries())
      .map(([sz, qty]) => `${sz} (${qty} pcs)`)
      .join(', ');
    warnings.push(
      `Sizes outside the 18–46 template grid (${list}) are not shown in the size table and must be written manually on paper.`
    );
  }

  if (Array.isArray(order.teams) && order.teams.length > 0) {
    if (order.teams.length > 13) {
      warnings.push(
        `Order has ${order.teams.length} teams, but the Order Sheet template supports at most 13 teams.`
      );
    }
    data.teams = order.teams.slice(0, 13).map((team, idx) => {
      const teamName = String(team?.name || '');
      if (teamName.length > 14) {
        warnings.push(
          `Team ${idx + 1} name "${teamName}" exceeds 14 characters and may appear compressed.`
        );
      }
      const entries = Object.entries(team?.sizes || {});
      if (entries.length > 12) {
        warnings.push(
          `Team ${idx + 1} ("${teamName || 'Unnamed'}") has ${entries.length} sizes; template fits up to 12 sizes per team cleanly.`
        );
      }
      return { name: teamName, sizes: team?.sizes || {} };
    });
  }

  return { data, warnings };
}
