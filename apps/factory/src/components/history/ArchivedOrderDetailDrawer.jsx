import React, { useState } from 'react';
import {
  CheckCircle2,
  Phone,
  Calendar,
  Clock,
  FileText,
  Image as ImageIcon,
  X,
  Package,
  ZoomIn,
  Printer,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Badge } from '../ui/Badge';
import { OrderSheetPreview } from '../orders/OrderSheetPreview';
import { EventOrderSheetPreview } from '../orders/EventOrderSheetPreview';
import { GARMENT_SIZES } from '../../../../../shared/constants';
import { formatDateTime, safeMediaUrl } from '../../services/crmRepository';

export function ArchivedOrderDetailDrawer({ order, customers = [], garmentSizes = GARMENT_SIZES, onClose }) {
  const [previewImage, setPreviewImage] = useState(null);
  const [activeTab, setActiveTab] = useState('details');

  if (!order) return null;

  const customer = customers.find((c) => c.id === order.customerId);
  const mobileNumber = order.customerPhone || customer?.phone || '—';
  const rawImages = Array.isArray(order.images) && order.images.length > 0
    ? order.images
    : order.designImage
    ? [{ id: 'img-design', label: order.designImageName || 'Order Design', url: order.designImage }]
    : [];
  const images = rawImages
    .map((img) => ({ ...img, safeUrl: safeMediaUrl(img?.url) }))
    .filter((img) => Boolean(img.safeUrl));
  const documents = Array.isArray(order.documents) ? order.documents : [];
  const items = Array.isArray(order.items) ? order.items : [];
  const stageHistory = Array.isArray(order.stageHistory) ? order.stageHistory : [];

  return (
    <>
      <Modal
        open={Boolean(order)}
        onClose={onClose}
        title={`${order.customerName} — Order No. ${order.id}`}
        size="lg"
        variant="drawer"
      >
        <div className="crm-stack" style={{ gap: 18 }}>
          {/* Hero Header — Read-Only Archived Record */}
          <div className="od-hero">
            <div className="od-hero__left">
              <div className="od-thumb" aria-hidden="true">
                {(order.customerName || 'A')
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  <Badge tone="success">Dispatched</Badge>
                  {order.orderKind === 'event' && (
                    <Badge tone="blue">
                      Event · {Number(order.teamCount) || order.teams?.length || 0} Teams
                    </Badge>
                  )}
                  <Badge tone="neutral">Read-Only Archive</Badge>
                </div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: 'var(--color-ink-primary)' }}>
                  {order.customerName}
                </h2>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--color-ink-secondary)', marginTop: 2 }}>
                  Order No. {order.id}
                  {order.billNo ? ` · Bill ${order.billNo}` : ''}
                </div>
              </div>
            </div>
          </div>

          {/* Details / Printable Order Sheet Tabs */}
          <div className="ord-pill-tabs" role="tablist" aria-label="Archived order view mode" style={{ alignSelf: 'flex-start' }}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'details'}
              className={`ord-pill-tab ${activeTab === 'details' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setActiveTab('details')}
            >
              Order Details
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sheet'}
              className={`ord-pill-tab ${activeTab === 'sheet' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setActiveTab('sheet')}
            >
              <Printer size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
              Order Sheet
            </button>
          </div>

          {activeTab === 'sheet' ? (
            order.orderKind === 'event' ? (
              <EventOrderSheetPreview order={order} garmentSizes={garmentSizes} />
            ) : (
              <OrderSheetPreview order={order} />
            )
          ) : (
            <>
          {/* Basic Information */}
          <div className="od-specs-card">
            <div>
              <div className="od-spec__label">Party Name</div>
              <div className="od-spec__value">{order.customerName}</div>
              <div className="od-spec__sub">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Phone size={11} /> {mobileNumber}
                </span>
              </div>
            </div>
            <div>
              <div className="od-spec__label">Order Number</div>
              <div className="od-spec__value">Order No. {order.id}</div>
              <div className="od-spec__sub">Bill: {order.billNo || '—'}</div>
            </div>
            <div>
              <div className="od-spec__label">Original Order Date</div>
              <div className="od-spec__value">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Calendar size={13} /> {order.createdAt || '—'}
                </span>
              </div>
              <div className="od-spec__sub">Total Qty: {order.totalQty} pcs</div>
            </div>
            <div>
              <div className="od-spec__label">Dispatch Date &amp; Time</div>
              <div className="od-spec__value" style={{ color: 'var(--color-success-ink)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Clock size={13} /> {formatDateTime(order.dispatchedAt)}
                </span>
              </div>
              <div className="od-spec__sub">Status: Dispatched</div>
            </div>
          </div>

          {/* Products & Specifications */}
          <div className="crm-stack" style={{ gap: 10 }}>
            <div className="ui-field__label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Package size={14} />
              <span>Products &amp; Specifications ({items.length})</span>
            </div>
            <div className="crm-stack" style={{ gap: 8 }}>
              {items.map((item, idx) => (
                <div
                  key={`${item.sku || item.name}-${idx}`}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg-surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--color-ink-primary)' }}>
                      {item.name}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {item.category && <Badge tone="blue">{item.category}</Badge>}
                      <Badge tone="neutral">{item.qty} pcs</Badge>
                    </div>
                  </div>
                  {item.sizes && (
                    <div style={{ fontSize: 12.5, color: 'var(--color-ink-secondary)' }}>
                      <strong>Sizes:</strong> {item.sizes}
                    </div>
                  )}
                  {item.specs && (
                    <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)' }}>
                      <strong>Specifications:</strong> {item.specs}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Images & Documents */}
          <div className="crm-stack" style={{ gap: 10 }}>
            <div className="ui-field__label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <ImageIcon size={14} />
              <span>Images &amp; Documents</span>
            </div>

            {images.length > 0 ? (
              <div className="ah-image-grid">
                {images.map((img) => (
                  <button
                    key={img.id || img.label}
                    type="button"
                    className="ah-image-card"
                    onClick={() => setPreviewImage(img)}
                  >
                    <img src={img.safeUrl} alt={img.label || 'Order image'} />
                    <div className="ah-image-card__caption">
                      <span>{img.label || 'Order Image'}</span>
                      <ZoomIn size={13} />
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)' }}>
                No archived images attached to this order.
              </div>
            )}

            {documents.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                {documents.map((doc) => {
                  const fileName = typeof doc === 'string' ? doc : doc.fileName;
                  const key = typeof doc === 'string' ? doc : doc.documentId || doc.fileName;
                  const fileUrl = typeof doc === 'string' ? null : safeMediaUrl(doc.url || doc.dataUrl);
                  return fileUrl ? (
                    <a
                      key={key}
                      href={fileUrl}
                      download={fileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ah-doc-chip"
                      style={{ textDecoration: 'none', color: 'var(--color-blue-primary)' }}
                    >
                      <FileText size={13} color="var(--color-blue-primary)" />
                      <span>{fileName}</span>
                    </a>
                  ) : (
                    <span key={key} className="ah-doc-chip">
                      <FileText size={13} color="var(--color-blue-primary)" />
                      <span>{fileName}</span>
                    </span>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)' }}>
                No PDF documents attached to this order.
              </div>
            )}
          </div>

          {/* Production History */}
          {stageHistory.length > 0 && (
            <div className="crm-stack" style={{ gap: 10 }}>
              <div className="ui-field__label">Production History (Order Placed → Dispatch)</div>
              <div
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-bg-surface)',
                  overflow: 'hidden',
                }}
              >
                {stageHistory.map((step, idx) => (
                  <div
                    key={`${step.stageName}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '10px 14px',
                      borderBottom:
                        idx < stageHistory.length - 1 ? '1px solid var(--color-border)' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <CheckCircle2 size={15} color="var(--color-success-ink)" />
                      <span style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--color-ink-primary)' }}>
                        {step.stageName}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Badge tone="success">{step.status || 'Completed'}</Badge>
                      <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                        {formatDateTime(step.completedAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
            </>
          )}
        </div>
      </Modal>

      {/* Lightbox Image Preview */}
      {previewImage && (
        <div
          className="ah-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.label || 'Image preview'}
          onClick={() => setPreviewImage(null)}
        >
          <div className="ah-lightbox__content" onClick={(e) => e.stopPropagation()}>
            <div className="ah-lightbox__head">
              <strong>{previewImage.label || 'Order Image'}</strong>
              <button
                type="button"
                className="ui-icon-btn"
                onClick={() => setPreviewImage(null)}
                aria-label="Close image preview"
              >
                <X size={18} />
              </button>
            </div>
            <img src={previewImage.safeUrl || safeMediaUrl(previewImage.url)} alt={previewImage.label || 'Order preview'} />
          </div>
        </div>
      )}
    </>
  );
}
