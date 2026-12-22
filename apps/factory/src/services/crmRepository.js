import { MEDIA_LIMITS } from '../../../../shared/constants.js';

export const IST_TIMEZONE = 'Asia/Kolkata';

export function getTodayISO(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addDaysFromTodayISO(days, baseDate = new Date()) {
  const todayIst = getTodayISO(baseDate);
  const utcMidnight = new Date(`${todayIst}T00:00:00.000Z`);
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() + Number(days || 0));
  return utcMidnight.toISOString().slice(0, 10);
}

export function getTimeGreeting(date = new Date()) {
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    hour12: false,
  }).format(date);
  const hr = Number.parseInt(hourStr, 10);
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export function safeMediaUrl(rawUrl, { allowBlob = false } = {}) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('file:')
  ) {
    return null;
  }
  if (lower.startsWith('blob:')) {
    return allowBlob ? trimmed : null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return trimmed;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

export function isCuttingStage(stage) {
  if (!stage) return false;
  return (
    stage.id === 'stg-cutting' ||
    String(stage.name || '').trim().toLowerCase() === 'cutting'
  );
}

export function getCuttingStageId(stages = []) {
  const found = stages.find(isCuttingStage);
  return found ? found.id : 'stg-cutting';
}

export function matchesOrderSearch(order, query, customers = []) {
  if (!query || !query.trim()) return true;
  const q = query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const customer = customers.find((c) => c.id === order.customerId);
  const phone = (order.customerPhone || customer?.phone || '').toLowerCase();
  const phoneDigits = phone.replace(/\D/g, '');

  return (
    (order.customerName || '').toLowerCase().includes(q) ||
    (order.partyName || '').toLowerCase().includes(q) ||
    (order.id || '').toLowerCase().includes(q) ||
    (order.billNo || '').toLowerCase().includes(q) ||
    (order.title || '').toLowerCase().includes(q) ||
    (order.productType || '').toLowerCase().includes(q) ||
    (order.designer || '').toLowerCase().includes(q) ||
    (order.cuttingMaster || '').toLowerCase().includes(q) ||
    (phone && phone.includes(q)) ||
    (qDigits.length >= 3 && phoneDigits.includes(qDigits))
  );
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    timeZone: IST_TIMEZONE,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function validateMediaFile(file, kind) {
  if (!file) {
    return 'No file selected.';
  }
  const mime = String(file.type || '').toLowerCase();
  if (kind === 'image') {
    if (!MEDIA_LIMITS.IMAGE_MIME_TYPES.includes(mime)) {
      return `"${file.name}" is not a supported image type. Use PNG, JPEG, or WebP.`;
    }
    if (file.size > MEDIA_LIMITS.IMAGE_MAX_BYTES) {
      return `"${file.name}" exceeds the 5 MB image upload limit.`;
    }
    return null;
  }
  if (kind === 'pdf') {
    const isPdfMime = MEDIA_LIMITS.PDF_MIME_TYPES.includes(mime);
    const isPdfExt = String(file.name || '').toLowerCase().endsWith('.pdf');
    if (!isPdfMime && !isPdfExt) {
      return `"${file.name}" must be a PDF document.`;
    }
    if (file.size > MEDIA_LIMITS.PDF_MAX_BYTES) {
      return `"${file.name}" exceeds the 10 MB PDF upload limit.`;
    }
    return null;
  }
  return 'Unsupported upload type.';
}

export const crmRepository = {
  exportArchivedOrdersCSV(records = [], filename = 'athelitpro-order-history.csv') {
    const escapeCell = (val) => {
      const str = String(val ?? '');
      if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      'Order ID',
      'Order Number',
      'Bill Number',
      'Party Name',
      'Customer Phone',
      'Order Date',
      'Dispatch Date',
      'Dispatch Time',
      'Products',
      'Total Qty',
      'Status',
    ];

    const rows = records.map((o) => {
      const d = o.dispatchedAt ? new Date(o.dispatchedAt) : null;
      const validDispatch = d && !Number.isNaN(d.getTime());
      const dispatchDate =
        o.dispatchDateKey || (validDispatch ? getTodayISO(d) : '');
      const dispatchTime = validDispatch
        ? d.toLocaleTimeString('en-IN', {
            timeZone: IST_TIMEZONE,
            hour: '2-digit',
            minute: '2-digit',
          })
        : '';
      const products =
        Array.isArray(o.items) && o.items.length > 0
          ? o.items.map((i) => `${i.name} (${i.qty})`).join('; ')
          : o.title || o.productType || '';

      return [
        o.orderId || o.id,
        o.orderNumber || o.id,
        o.billNumber || o.billNo || '',
        o.partyName || o.customerName || '',
        o.customerPhone || '',
        o.orderCreatedAt ? String(o.orderCreatedAt).slice(0, 10) : o.createdAt || '',
        dispatchDate,
        dispatchTime,
        products,
        o.totalQty ?? 0,
        'Dispatched',
      ];
    });

    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCell).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  exportArchivedOrdersPDF(
    records = [],
    reportTitle = 'AthleitPRO — Order History Report'
  ) {
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) return false;

    const escapeHtml = (str) =>
      String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const totalQty = records.reduce((s, o) => s + (Number(o.totalQty) || 0), 0);

    const rowsHtml = records
      .map((o) => {
        const d = o.dispatchedAt ? new Date(o.dispatchedAt) : null;
        const dispatchStr =
          d && !Number.isNaN(d.getTime())
            ? d.toLocaleString('en-IN', {
                timeZone: IST_TIMEZONE,
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : '—';
        const products =
          Array.isArray(o.items) && o.items.length > 0
            ? o.items.map((i) => `${i.name} (${i.qty})`).join(', ')
            : o.title || o.productType || '—';

        return `
          <tr>
            <td><strong>${escapeHtml(o.partyName || o.customerName)}</strong><br/><span class="muted">Order No. ${escapeHtml(o.orderNumber || o.id)}</span></td>
            <td>${escapeHtml(o.customerPhone || '—')}</td>
            <td>${escapeHtml(products)}</td>
            <td>${escapeHtml(o.totalQty ?? 0)} pcs</td>
            <td>${escapeHtml(dispatchStr)}</td>
            <td>Dispatched</td>
          </tr>
        `;
      })
      .join('');

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${escapeHtml(reportTitle)}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0b162c; padding: 28px; }
            h1 { margin: 0 0 4px; font-size: 20px; }
            .meta { color: #64748b; font-size: 12.5px; margin-bottom: 18px; }
            table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
            th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
            th { background: #f8fafc; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
            .muted { color: #64748b; font-size: 11.5px; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          <h1>${escapeHtml(reportTitle)}</h1>
          <div class="meta">Generated ${escapeHtml(new Date().toLocaleString())} · ${records.length} orders · ${totalQty.toLocaleString()} total pcs</div>
          <table>
            <thead>
              <tr>
                <th>Party / Order No.</th>
                <th>Mobile</th>
                <th>Products</th>
                <th>Quantity</th>
                <th>Dispatched</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
    return true;
  },
};
