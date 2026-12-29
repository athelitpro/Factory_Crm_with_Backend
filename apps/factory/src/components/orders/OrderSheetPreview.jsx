import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, AlertTriangle, Loader2, Pencil, RotateCcw, Upload, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { mapOrderToSheetData } from '../../utils/orderSheetMapper';
import { extractFirebaseErrorMessage } from '../../../../../shared/firebase';
import { safeMediaUrl, validateMediaFile } from '../../services/crmRepository';
import {
  deleteStorageObjectBestEffort,
  uploadOrderImage,
} from '../../services/firebaseRepository';

// A4 at 96dpi: 210mm ≈ 794px, 296.8mm ≈ 1122px
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1122;

const MANUAL_HEADER_FIELDS = [
  { key: 'serial', label: 'Serial No.' },
  { key: 'label', label: 'Label' },
  { key: 'ourSrc', label: 'Our Src' },
  { key: 'partyTime', label: 'Party Bk. Time', placeholder: 'e.g. 11:30 AM' },
  { key: 'factoryTime', label: 'Factory Bk. Time', placeholder: 'e.g. 02:15 PM' },
];

const MANUAL_SPEC_FIELDS = [
  { key: 'fabric', label: 'Fabric' },
  { key: 'collar', label: 'Collar' },
  { key: 'sleeve', label: 'Sleeve' },
  { key: 'bottom', label: 'Bottom' },
  { key: 'front', label: 'Front' },
  { key: 'back', label: 'Back Side' },
  { key: 'packing', label: 'Packing' },
  { key: 'button', label: 'Button' },
  { key: 'frontNote', label: 'Front Diagram Note' },
  { key: 'backNote', label: 'Back Diagram Note' },
  { key: 'trackFabric1', label: 'Track / Shorts Fabric 1' },
  { key: 'trackFabric2', label: 'Track / Shorts Fabric 2' },
];

function preloadImageUrl(url) {
  if (!url) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new window.Image();
    const timer = window.setTimeout(resolve, 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve();
    };
    img.src = url;
  });
}

export function OrderSheetPreview({ order, canEdit = false, onUpdateOrder }) {
  const iframeRef = useRef(null);
  const containerRef = useRef(null);
  const fileInputRef = useRef(null);
  const activeUploadSlotRef = useRef('upper');
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [sheetReady, setSheetReady] = useState(false);
  const [scale, setScale] = useState(0.8);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualFields, setManualFields] = useState({});
  const [sheetPhotos, setSheetPhotos] = useState(() => ({
    upper: order?.orderSheetPhotos?.upper || null,
    lower: order?.orderSheetPhotos?.lower || null,
  }));
  const [uploadingSlot, setUploadingSlot] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [photoError, setPhotoError] = useState('');

  // Reset manual overrides when switching orders
  useEffect(() => {
    setManualFields({});
    setPhotoError('');
  }, [order?.id]);

  // Keep synced with saved orderSheetPhotos from Firestore
  useEffect(() => {
    setSheetPhotos({
      upper: order?.orderSheetPhotos?.upper || null,
      lower: order?.orderSheetPhotos?.lower || null,
    });
  }, [order?.orderSheetPhotos]);

  const { data: baseData, warnings: baseWarnings } = useMemo(
    () => mapOrderToSheetData(order),
    [order]
  );

  const canUploadPhotos = Boolean(canEdit && typeof onUpdateOrder === 'function' && order?.id);

  const { mergedData, warnings } = useMemo(() => {
    const nextData = {
      ...baseData,
      upperPhotoUrl: safeMediaUrl(sheetPhotos?.upper?.url) || baseData.upperPhotoUrl || '',
      lowerPhotoUrl: safeMediaUrl(sheetPhotos?.lower?.url) || baseData.lowerPhotoUrl || '',
      photoReadonly: !canUploadPhotos,
    };

    for (const [k, v] of Object.entries(manualFields)) {
      if (typeof v === 'string' && v.trim() !== '') {
        nextData[k] = v.trim();
      }
    }

    return { mergedData: nextData, warnings: baseWarnings };
  }, [baseData, baseWarnings, manualFields, sheetPhotos, canUploadPhotos]);

  const triggerPhotoPicker = (slot) => {
    if (!canUploadPhotos || uploadingSlot) return;
    activeUploadSlotRef.current = slot === 'lower' ? 'lower' : 'upper';
    setPhotoError('');
    fileInputRef.current?.click();
  };

  useEffect(() => {
    if (!canUploadPhotos) return undefined;
    const handleMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== 'order-sheet-photo-click') return;
      const slot = event.data.slot === 'lower' ? 'lower' : 'upper';
      triggerPhotoPicker(slot);
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [canUploadPhotos, uploadingSlot]);

  const handlePhotoFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canUploadPhotos) return;

    const slot = activeUploadSlotRef.current === 'lower' ? 'lower' : 'upper';
    const validationErr = validateMediaFile(file, 'image');
    if (validationErr) {
      setPhotoError(validationErr);
      return;
    }

    setPhotoError('');
    setUploadingSlot(slot);
    setUploadProgress(0);
    let uploadedMeta = null;
    try {
      uploadedMeta = await uploadOrderImage(order.id, file, (pct) => {
        setUploadProgress(pct);
      });
      const nextPhotos = {
        upper: slot === 'upper' ? uploadedMeta : sheetPhotos?.upper || null,
        lower: slot === 'lower' ? uploadedMeta : sheetPhotos?.lower || null,
      };
      await onUpdateOrder(order.id, { orderSheetPhotos: nextPhotos });
      setSheetPhotos(nextPhotos);
    } catch (err) {
      if (uploadedMeta?.storagePath) {
        deleteStorageObjectBestEffort(uploadedMeta.storagePath);
      }
      setPhotoError(extractFirebaseErrorMessage(err, 'Unable to upload order sheet photo.'));
    } finally {
      setUploadingSlot(null);
      setUploadProgress(0);
    }
  };

  const handleRemoveSlotPhoto = async (slot) => {
    if (!canUploadPhotos || uploadingSlot) return;
    setPhotoError('');
    setUploadingSlot(slot);
    try {
      const nextPhotos = {
        upper: slot === 'upper' ? null : sheetPhotos?.upper || null,
        lower: slot === 'lower' ? null : sheetPhotos?.lower || null,
      };
      await onUpdateOrder(order.id, { orderSheetPhotos: nextPhotos });
      setSheetPhotos(nextPhotos);
    } catch (err) {
      setPhotoError(extractFirebaseErrorMessage(err, 'Unable to remove photo.'));
    } finally {
      setUploadingSlot(null);
    }
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;

    const updateScale = () => {
      const avail = Math.max(260, el.clientWidth - 24);
      setScale(Math.min(1, avail / A4_WIDTH_PX));
    };
    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!iframeLoaded) return undefined;
    let cancelled = false;
    setSheetReady(false);

    const win = iframeRef.current?.contentWindow;
    const doc = iframeRef.current?.contentDocument;
    if (!win || !doc || typeof win.fillOrder !== 'function') return undefined;

    const applyData = async () => {
      try {
        await Promise.all([
          doc.fonts?.ready ? doc.fonts.ready : Promise.resolve(),
          preloadImageUrl(mergedData.upperPhotoUrl),
          preloadImageUrl(mergedData.lowerPhotoUrl),
        ]);
        if (cancelled) return;
        win.fillOrder(mergedData);
        window.requestAnimationFrame(() => {
          if (!cancelled) setSheetReady(true);
        });
      } catch {
        if (!cancelled) setSheetReady(true);
      }
    };

    applyData();
    return () => {
      cancelled = true;
    };
  }, [iframeLoaded, mergedData]);

  const handlePrint = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !sheetReady) return;
    win.focus();
    win.print();
  };

  const hasManualEdits = Object.values(manualFields).some(
    (v) => String(v || '').trim() !== ''
  );

  return (
    <div className="crm-stack" style={{ gap: 12 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
            Printable A4 Order Sheet
          </div>
          <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
            Synced from saved order data · Fill blank fields manually below or by pen after printing.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {canUploadPhotos && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={handlePhotoFileSelected}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={Boolean(uploadingSlot)}
                onClick={() => triggerPhotoPicker('upper')}
              >
                <Upload size={14} />
                <span>
                  {uploadingSlot === 'upper'
                    ? `Uploading (${uploadProgress}%)...`
                    : sheetPhotos?.upper
                    ? 'Change Upper Photo'
                    : 'Upload Upper Photo'}
                </span>
              </Button>
              {sheetPhotos?.upper && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={Boolean(uploadingSlot)}
                  onClick={() => handleRemoveSlotPhoto('upper')}
                  aria-label="Remove upper design photo"
                >
                  <Trash2 size={14} />
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={Boolean(uploadingSlot)}
                onClick={() => triggerPhotoPicker('lower')}
              >
                <Upload size={14} />
                <span>
                  {uploadingSlot === 'lower'
                    ? `Uploading (${uploadProgress}%)...`
                    : sheetPhotos?.lower
                    ? 'Change Lower Photo'
                    : 'Upload Lower Photo'}
                </span>
              </Button>
              {sheetPhotos?.lower && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={Boolean(uploadingSlot)}
                  onClick={() => handleRemoveSlotPhoto('lower')}
                  aria-label="Remove lower design photo"
                >
                  <Trash2 size={14} />
                </Button>
              )}
            </>
          )}
          <Button
            type="button"
            variant={showManualForm ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setShowManualForm((prev) => !prev)}
          >
            <Pencil size={14} />
            <span>{showManualForm ? 'Hide Manual Fields' : 'Fill Fields Manually'}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!sheetReady || Boolean(uploadingSlot)}
            onClick={handlePrint}
          >
            {sheetReady ? <Printer size={15} /> : <Loader2 size={15} className="animate-spin" />}
            <span>{sheetReady ? 'Print Order Sheet' : 'Preparing Sheet...'}</span>
          </Button>
        </div>
      </div>

      {photoError && (
        <div className="ui-alert ui-alert--error" role="alert">
          {photoError}
        </div>
      )}

      {showManualForm && (
        <div
          style={{
            padding: 14,
            borderRadius: 14,
            border: '1px solid var(--color-border)',
            background: '#f8fafc',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
              Optional Sheet Fields (updates preview live for printing)
            </div>
            {hasManualEdits && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setManualFields({});
                }}
              >
                <RotateCcw size={13} />
                <span>Clear Manual Entries</span>
              </Button>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))',
              gap: 10,
            }}
          >
            {[...MANUAL_HEADER_FIELDS, ...MANUAL_SPEC_FIELDS].map((f) => (
              <Input
                key={f.key}
                id={`os-manual-${f.key}`}
                size="sm"
                label={f.label}
                placeholder={f.placeholder || 'Optional'}
                value={manualFields[f.key] ?? ''}
                onChange={(e) =>
                  setManualFields((prev) => ({ ...prev, [f.key]: e.target.value }))
                }
              />
            ))}
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div
          className="ui-alert"
          style={{
            background: '#fffbeb',
            borderColor: '#fde68a',
            color: '#92400e',
            alignItems: 'flex-start',
          }}
          role="status"
        >
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>
            {warnings.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </div>
        </div>
      )}

      <div
        ref={containerRef}
        style={{
          width: '100%',
          overflow: 'hidden',
          padding: 12,
          borderRadius: 14,
          border: '1px solid var(--color-border)',
          background: '#f1f5f9',
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            width: Math.round(A4_WIDTH_PX * scale),
            height: Math.round(A4_HEIGHT_PX * scale),
            position: 'relative',
            boxShadow: '0 12px 32px -12px rgba(15, 23, 42, 0.22)',
            background: '#ffffff',
            borderRadius: 4,
            overflow: 'hidden',
          }}
        >
          <iframe
            ref={iframeRef}
            title={`Order Sheet ${order?.id || ''}`}
            src="/order-sheet-template.html?v=20261229-3"
            onLoad={() => setIframeLoaded(true)}
            style={{
              width: A4_WIDTH_PX,
              height: A4_HEIGHT_PX,
              border: 0,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              display: 'block',
              background: '#ffffff',
            }}
          />
        </div>
      </div>
    </div>
  );
}
