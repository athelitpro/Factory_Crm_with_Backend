import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, AlertTriangle, Loader2, Pencil, RotateCcw, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { mapOrderToSheetData } from '../../utils/orderSheetMapper';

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

function parseTeamSizesText(rawText = '') {
  const sizes = {};
  String(rawText)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const [szRaw, qtyRaw] = part.split(/[:=\s]+/).map((s) => s.trim());
      const qty = Number(qtyRaw);
      if (szRaw && Number.isFinite(qty) && qty > 0) {
        sizes[szRaw] = (sizes[szRaw] || 0) + qty;
      }
    });
  return sizes;
}

export function OrderSheetPreview({ order }) {
  const iframeRef = useRef(null);
  const containerRef = useRef(null);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [sheetReady, setSheetReady] = useState(false);
  const [scale, setScale] = useState(0.8);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualFields, setManualFields] = useState({});
  const [manualTeams, setManualTeams] = useState([]); // [{ id, name, sizesText }]

  // Reset manual overrides when switching orders
  useEffect(() => {
    setManualFields({});
    setManualTeams([]);
  }, [order?.id]);

  const { data: baseData, warnings: baseWarnings } = useMemo(
    () => mapOrderToSheetData(order),
    [order]
  );

  const { mergedData, warnings } = useMemo(() => {
    const nextData = { ...baseData };
    const nextWarnings = [...baseWarnings];

    for (const [k, v] of Object.entries(manualFields)) {
      if (typeof v === 'string' && v.trim() !== '') {
        nextData[k] = v.trim();
      }
    }

    if (manualTeams.length > 0) {
      if (manualTeams.length > 13) {
        nextWarnings.push(
          `You entered ${manualTeams.length} teams, but the Order Sheet template supports at most 13 teams.`
        );
      }
      nextData.teams = manualTeams.slice(0, 13).map((t, idx) => {
        const teamName = String(t.name || '').trim();
        const sizes = parseTeamSizesText(t.sizesText);
        if (teamName.length > 14) {
          nextWarnings.push(
            `Team ${idx + 1} name "${teamName}" exceeds 14 characters and may appear compressed.`
          );
        }
        const sizeCount = Object.keys(sizes).length;
        if (sizeCount > 12) {
          nextWarnings.push(
            `Team ${idx + 1} ("${teamName || 'Unnamed'}") has ${sizeCount} sizes; template fits up to 12 sizes per team cleanly.`
          );
        }
        return { name: teamName, sizes };
      });
    }

    return { mergedData: nextData, warnings: nextWarnings };
  }, [baseData, baseWarnings, manualFields, manualTeams]);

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
        if (doc.fonts?.ready) {
          await doc.fonts.ready;
        }
        if (cancelled) return;
        win.fillOrder(mergedData);
        setSheetReady(true);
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

  const hasManualEdits =
    Object.values(manualFields).some((v) => String(v || '').trim() !== '') ||
    manualTeams.length > 0;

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
            disabled={!sheetReady}
            onClick={handlePrint}
          >
            {sheetReady ? <Printer size={15} /> : <Loader2 size={15} className="animate-spin" />}
            <span>{sheetReady ? 'Print Order Sheet' : 'Preparing Sheet...'}</span>
          </Button>
        </div>
      </div>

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
                  setManualTeams([]);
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

          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--color-border)' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginBottom: 8,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
                Teams / Symbols ({manualTeams.length}/13)
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={manualTeams.length >= 13}
                onClick={() =>
                  setManualTeams((prev) => [
                    ...prev,
                    { id: `${Date.now()}-${prev.length}`, name: '', sizesText: '' },
                  ])
                }
              >
                <Plus size={13} />
                <span>Add Team</span>
              </Button>
            </div>

            {manualTeams.length > 0 && (
              <div className="crm-stack" style={{ gap: 8 }}>
                {manualTeams.map((team, idx) => (
                  <div
                    key={team.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(140px, 1fr) minmax(180px, 1.5fr) auto',
                      gap: 8,
                      alignItems: 'end',
                    }}
                  >
                    <Input
                      id={`os-team-name-${idx}`}
                      size="sm"
                      label={`Team ${idx + 1} Name`}
                      placeholder="e.g. Lions"
                      value={team.name}
                      onChange={(e) =>
                        setManualTeams((prev) =>
                          prev.map((t) => (t.id === team.id ? { ...t, name: e.target.value } : t))
                        )
                      }
                    />
                    <Input
                      id={`os-team-sizes-${idx}`}
                      size="sm"
                      label="Sizes (size:qty, ...)"
                      placeholder="e.g. 44:2, 42:5, 40:3"
                      value={team.sizesText}
                      onChange={(e) =>
                        setManualTeams((prev) =>
                          prev.map((t) =>
                            t.id === team.id ? { ...t, sizesText: e.target.value } : t
                          )
                        )
                      }
                    />
                    <button
                      type="button"
                      className="ui-icon-btn"
                      aria-label={`Remove team ${idx + 1}`}
                      onClick={() =>
                        setManualTeams((prev) => prev.filter((t) => t.id !== team.id))
                      }
                      style={{ marginBottom: 4 }}
                    >
                      <Trash2 size={14} color="#b91c1c" />
                    </button>
                  </div>
                ))}
              </div>
            )}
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
            src="/order-sheet-template.html"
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
