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

export function hasClientPermission(userRole, permissions, permission) {
  if (userRole === 'admin') return true;
  if (!permission) return false;
  return Array.isArray(permissions) && permissions.includes(permission);
}

export function canClientApproveStage(userRole, approvalScopeMode, approvedStageIds, stageId) {
  if (userRole === 'admin') return true;
  if (approvalScopeMode === 'all') return true;
  if (!stageId) return false;
  return Array.isArray(approvedStageIds) && approvedStageIds.includes(stageId);
}

export function formatApprovalActionLabel(action) {
  switch (action) {
    case 'approved_and_moved':
      return 'Approved & Moved';
    case 'marked_completed':
      return 'Marked Completed';
    case 'marked_in_progress':
      return 'Marked In Progress';
    case 'reversed':
      return 'Moved Backward';
    case 'cutting_completed':
      return 'Cutting Completed';
    case 'dispatched':
      return 'Dispatched';
    default:
      return action || 'Updated';
  }
}

export function getApprovalActionTone(action) {
  switch (action) {
    case 'approved_and_moved':
    case 'marked_completed':
    case 'cutting_completed':
    case 'dispatched':
      return 'success';
    case 'marked_in_progress':
      return 'blue';
    case 'reversed':
      return 'warning';
    default:
      return 'neutral';
  }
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
    reportTitle = 'Athelitpro — Order History Report'
  ) {
    const win = window.open('', '_blank', 'width=1024,height=760');
    if (!win) return false;

    const escapeHtml = (str) =>
      String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    const lockupUrl = `${origin}/brand/athelitpro-lockup.png`;

    const cleanBannerTitle = String(reportTitle || 'Order History').replace(
      /^(AthleitPRO|Athelitpro)\s*[—-]\s*/i,
      ''
    );

    const totalQty = records.reduce((s, o) => s + (Number(o.totalQty) || 0), 0);
    const generatedStr = new Date().toLocaleString('en-IN', {
      timeZone: IST_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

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
            <td>
              <div class="party-name">${escapeHtml(o.partyName || o.customerName)}</div>
              <div class="order-no">Order No. ${escapeHtml(o.orderNumber || o.id)}</div>
            </td>
            <td>${escapeHtml(o.customerPhone || '—')}</td>
            <td>${escapeHtml(products)}</td>
            <td class="qty-cell">${escapeHtml(o.totalQty ?? 0)} pcs</td>
            <td>${escapeHtml(dispatchStr)}</td>
            <td class="status-cell"><span class="status-pill">DISPATCHED</span></td>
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
            @page {
              size: A4 landscape;
              margin: 12mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            body {
              margin: 0;
              font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              color: #0b162c;
              background: #ffffff;
            }
            .top-accent {
              display: flex;
              height: 6px;
              width: 100%;
            }
            .top-accent__blue {
              width: 21%;
              background: #1d70e8;
            }
            .top-accent__navy {
              width: 79%;
              background: #071936;
            }
            .page-wrap {
              position: relative;
              padding: 20px 28px 32px;
            }
            .watermark {
              position: fixed;
              left: 50%;
              top: 56%;
              transform: translate(-50%, -50%);
              width: 360px;
              opacity: 0.06;
              pointer-events: none;
              z-index: 0;
            }
            .brand-header {
              position: relative;
              z-index: 1;
              display: flex;
              align-items: center;
              gap: 14px;
              margin-bottom: 18px;
            }
            .brand-header__logo {
              height: 34px;
              width: auto;
              object-fit: contain;
            }
            .brand-header__sep {
              width: 1.5px;
              height: 26px;
              background: #cbd5e1;
            }
            .brand-header__title {
              font-size: 18px;
              font-weight: 700;
              color: #0b162c;
              letter-spacing: -0.01em;
            }
            .summary-banner {
              position: relative;
              z-index: 1;
              border: 1.5px solid #0b162c;
              border-radius: 10px;
              overflow: hidden;
              background: linear-gradient(135deg, #ffffff 0%, #ffffff 74%, #e8f1fd 74%, #dce9fc 100%);
              margin-bottom: 16px;
            }
            .summary-banner__tab {
              display: inline-block;
              background: #071936;
              color: #ffffff;
              font-size: 19px;
              font-weight: 700;
              padding: 8px 28px 8px 20px;
              border-bottom-right-radius: 14px;
              letter-spacing: -0.01em;
            }
            .summary-banner__meta {
              padding: 10px 20px 12px;
              font-size: 13px;
              color: #1e293b;
              font-weight: 500;
            }
            .summary-banner__meta span.dot {
              margin: 0 8px;
              color: #64748b;
            }
            .table-card {
              position: relative;
              z-index: 1;
              border: 1.5px solid #0b162c;
              border-radius: 10px;
              overflow: hidden;
              background: rgba(255, 255, 255, 0.9);
            }
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 12.5px;
            }
            thead th {
              background: #dce8fa;
              color: #0b162c;
              font-size: 11px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.04em;
              text-align: left;
              padding: 11px 14px;
              border-bottom: 1.5px solid #0b162c;
              border-right: 1px solid #bfd3f2;
            }
            thead th:last-child {
              border-right: none;
              text-align: center;
            }
            tbody td {
              padding: 11px 14px;
              border-bottom: 1px solid #e2e8f0;
              border-right: 1px solid #e2e8f0;
              vertical-align: middle;
              color: #0f172a;
            }
            tbody td:last-child {
              border-right: none;
            }
            tbody tr:nth-child(even) {
              background: rgba(244, 248, 255, 0.72);
            }
            tbody tr:last-child td {
              border-bottom: none;
            }
            .party-name {
              font-weight: 700;
              font-size: 13px;
              color: #0b162c;
              margin-bottom: 2px;
            }
            .order-no {
              font-size: 11.5px;
              color: #475569;
            }
            .qty-cell {
              font-weight: 600;
              white-space: nowrap;
            }
            .status-cell {
              text-align: center;
              white-space: nowrap;
            }
            .status-pill {
              display: inline-block;
              padding: 4px 12px;
              border-radius: 999px;
              background: #e0ecff;
              border: 1px solid #60a5fa;
              color: #083270;
              font-size: 10.5px;
              font-weight: 700;
              letter-spacing: 0.04em;
            }
            @media print {
              .page-wrap {
                padding: 14px 18px 20px;
              }
            }
          </style>
        </head>
        <body>
          <div class="top-accent">
            <div class="top-accent__blue"></div>
            <div class="top-accent__navy"></div>
          </div>

          <img class="watermark" src="${escapeHtml(lockupUrl)}" alt="" onerror="this.style.display='none'" />

          <div class="page-wrap">
            <header class="brand-header">
              <img class="brand-header__logo" src="${escapeHtml(lockupUrl)}" alt="ATHELITPRO" onerror="this.style.display='none'" />
              <div class="brand-header__sep"></div>
              <div class="brand-header__title">Order History</div>
            </header>

            <section class="summary-banner">
              <div class="summary-banner__tab">${escapeHtml(cleanBannerTitle)}</div>
              <div class="summary-banner__meta">
                Generated ${escapeHtml(generatedStr)}
                <span class="dot">&bull;</span>
                ${records.length} ${records.length === 1 ? 'order' : 'orders'}
                <span class="dot">&bull;</span>
                ${totalQty.toLocaleString()} total pcs
              </div>
            </section>

            <div class="table-card">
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
            </div>
          </div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 350);
    return true;
  },
};
