import React, { useState, useEffect, useRef } from 'react';
import {
  AlertCircle,
  Plus,
  Trash2,
  Copy,
  ChevronDown,
  ChevronUp,
  Save,
  Upload,
  X,
  Users,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { ProductTypeIcon } from '../components/ui/ProductTypeIcon';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import {
  EVENT_MAX_TEAMS,
  PRODUCT_TYPES,
  GARMENT_SIZES,
  computeSizeTotals,
  normalizeIndianPhoneDigits,
} from '../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';
import { addDaysFromTodayISO, validateMediaFile } from '../services/crmRepository';
import {
  createIdempotencyKey,
  deleteStorageObjectBestEffort,
  uploadOrderImage,
} from '../services/firebaseRepository';

function makeEmptyGrids() {
  return {
    'T-shirt': { half: {}, full: {} },
    Tracks: { half: {}, full: {} },
    Shorts: { half: {}, full: {} },
    Jacket: { half: {}, full: {} },
  };
}

function cloneGrids(grids) {
  const out = {};
  for (const pt of PRODUCT_TYPES) {
    out[pt] = {
      half: { ...(grids?.[pt]?.half || {}) },
      full: { ...(grids?.[pt]?.full || {}) },
    };
  }
  return out;
}

function makeTeam(idx, productTypes = ['T-shirt']) {
  return {
    id: `team-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    name: `Team ${idx}`,
    productTypes: [...productTypes],
    grids: makeEmptyGrids(),
    pendingPhoto: null, // { file, previewUrl, name }
  };
}

function computeTeamTotal(team, garmentSizes) {
  return team.productTypes.reduce((sum, pt) => {
    const { grandTotal } = computeSizeTotals(team.grids?.[pt] || { half: {}, full: {} }, garmentSizes);
    return sum + grandTotal;
  }, 0);
}

export function NewEventOrderView({
  orders = [],
  customers = [],
  staffList = [],
  stages = [],
  garmentSizes = GARMENT_SIZES,
  factorySettings = {},
  onCreateOrder,
  onCancel,
}) {
  const [orderNumber, setOrderNumber] = useState('');
  const [billNo, setBillNo] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [customerMode, setCustomerMode] = useState(customers.length > 0 ? 'existing' : 'new');
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerCity, setCustomerCity] = useState('');

  const [orderPlacedBy, setOrderPlacedBy] = useState(customers[0]?.contactPerson || '');
  const [designer, setDesigner] = useState(staffList[1]?.name || staffList[0]?.name || '');
  const [cuttingMaster, setCuttingMaster] = useState(staffList[2]?.name || staffList[0]?.name || '');

  const [partyBookingDate, setPartyBookingDate] = useState(addDaysFromTodayISO(0));
  const [factoryBookingDate, setFactoryBookingDate] = useState(addDaysFromTodayISO(0));
  const [dueDate, setDueDate] = useState(addDaysFromTodayISO(10));
  const [markUrgent, setMarkUrgent] = useState(false);

  const [teamCountInput, setTeamCountInput] = useState('6');
  const [applyProductsToAll, setApplyProductsToAll] = useState(true);
  const [globalProductTypes, setGlobalProductTypes] = useState(['T-shirt']);
  const [teams, setTeams] = useState(() => [
    makeTeam(1, ['T-shirt']),
    makeTeam(2, ['T-shirt']),
    makeTeam(3, ['T-shirt']),
    makeTeam(4, ['T-shirt']),
    makeTeam(5, ['T-shirt']),
    makeTeam(6, ['T-shirt']),
  ]);
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [uploadStatus, setUploadStatus] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submitIdempotencyKeyRef = useRef(null);
  const teamsRef = useRef(teams);
  teamsRef.current = teams;

  // Expand Team 1 initially
  useEffect(() => {
    if (teams.length > 0 && expandedIds.size === 0) {
      setExpandedIds(new Set([teams[0].id]));
    }
  }, []);

  useEffect(() => {
    return () => {
      teamsRef.current.forEach((t) => {
        if (t.pendingPhoto?.previewUrl) URL.revokeObjectURL(t.pendingPhoto.previewUrl);
      });
    };
  }, []);

  useEffect(() => {
    if (customerMode === 'existing' && !customerId && customers.length > 0) {
      setCustomerId(customers[0].id);
      if (!orderPlacedBy) {
        setOrderPlacedBy(customers[0].contactPerson || '');
      }
    }
  }, [customers, customerId, customerMode, orderPlacedBy]);

  useEffect(() => {
    if (staffList.length > 0) {
      setDesigner((prev) => prev || staffList[1]?.name || staffList[0]?.name || '');
      setCuttingMaster((prev) => prev || staffList[2]?.name || staffList[0]?.name || '');
    }
  }, [staffList]);

  const selectedExisting = customers.find((c) => c.id === customerId);
  const resolvedPartyName =
    customerMode === 'existing' ? selectedExisting?.name || '' : newCustomerName.trim();

  // Compute totals across all teams
  const totalsByProduct = PRODUCT_TYPES.reduce((acc, pt) => {
    acc[pt] = 0;
    return acc;
  }, {});

  const grandTotal = teams.reduce((sum, team) => {
    let teamSum = 0;
    team.productTypes.forEach((pt) => {
      const { grandTotal: gt } = computeSizeTotals(
        team.grids?.[pt] || { half: {}, full: {} },
        garmentSizes
      );
      totalsByProduct[pt] += gt;
      teamSum += gt;
    });
    return sum + teamSum;
  }, 0);

  const rawDailyLimit = Number(factorySettings?.dailyCapacityUnits);
  const dailyLimit = Number.isFinite(rawDailyLimit) && rawDailyLimit > 0 ? rawDailyLimit : null;
  const bookedPiecesForDate = orders
    .filter((o) => (o.factoryBookingDate || '') === factoryBookingDate)
    .reduce((sum, o) => sum + (Number(o.totalQty) || 0), 0);
  const remainingPieces = dailyLimit !== null ? Math.max(0, dailyLimit - bookedPiecesForDate) : null;
  const exceedsDailyLimit =
    dailyLimit !== null && grandTotal > 0 && bookedPiecesForDate + grandTotal > dailyLimit;

  let autoPriority = 'Normal';
  if (dueDate) {
    if (dueDate <= addDaysFromTodayISO(1)) autoPriority = 'Urgent';
    else if (dueDate <= addDaysFromTodayISO(3)) autoPriority = 'High';
  }
  const finalPriority = markUrgent ? 'Urgent' : autoPriority;

  const toggleExpand = (teamId) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  const handleApplyTeamCount = () => {
    const target = Math.max(1, Math.min(EVENT_MAX_TEAMS, parseInt(teamCountInput, 10) || 1));
    setTeamCountInput(String(target));
    setTeams((prev) => {
      if (target === prev.length) return prev;
      if (target > prev.length) {
        const added = [];
        for (let i = prev.length + 1; i <= target; i += 1) {
          added.push(makeTeam(i, applyProductsToAll ? globalProductTypes : ['T-shirt']));
        }
        return [...prev, ...added];
      }
      const removed = prev.slice(target);
      removed.forEach((t) => {
        if (t.pendingPhoto?.previewUrl) URL.revokeObjectURL(t.pendingPhoto.previewUrl);
      });
      return prev.slice(0, target);
    });
  };

  const handleAddTeam = () => {
    if (teams.length >= EVENT_MAX_TEAMS) {
      setError(`At most ${EVENT_MAX_TEAMS} teams are allowed in a single event order.`);
      return;
    }
    const nextTeam = makeTeam(teams.length + 1, applyProductsToAll ? globalProductTypes : ['T-shirt']);
    setTeams((prev) => [...prev, nextTeam]);
    setTeamCountInput(String(teams.length + 1));
    setExpandedIds((prev) => new Set([...prev, nextTeam.id]));
  };

  const handleRemoveTeam = (teamId) => {
    if (teams.length <= 1) return;
    setTeams((prev) => {
      const target = prev.find((t) => t.id === teamId);
      if (target?.pendingPhoto?.previewUrl) URL.revokeObjectURL(target.pendingPhoto.previewUrl);
      const next = prev.filter((t) => t.id !== teamId);
      setTeamCountInput(String(next.length));
      return next;
    });
  };

  const handleToggleGlobalProduct = (type) => {
    setGlobalProductTypes((prev) => {
      let next;
      if (prev.includes(type)) {
        if (prev.length === 1) return prev;
        next = prev.filter((t) => t !== type);
      } else {
        next = [...prev, type];
      }
      if (applyProductsToAll) {
        setTeams((prevTeams) =>
          prevTeams.map((t) => ({ ...t, productTypes: [...next] }))
        );
      }
      return next;
    });
  };

  const handleToggleTeamProduct = (teamId, type) => {
    if (applyProductsToAll) {
      handleToggleGlobalProduct(type);
      return;
    }
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== teamId) return t;
        const has = t.productTypes.includes(type);
        if (has && t.productTypes.length === 1) return t;
        const nextTypes = has
          ? t.productTypes.filter((p) => p !== type)
          : [...t.productTypes, type];
        return { ...t, productTypes: nextTypes };
      })
    );
  };

  const handleTeamSizeChange = (teamId, productType, rowKey, size, val) => {
    const num = val === '' ? '' : Math.max(0, parseInt(val, 10) || 0);
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== teamId) return t;
        return {
          ...t,
          grids: {
            ...t.grids,
            [productType]: {
              ...(t.grids?.[productType] || { half: {}, full: {} }),
              [rowKey]: {
                ...(t.grids?.[productType]?.[rowKey] || {}),
                [size]: num,
              },
            },
          },
        };
      })
    );
  };

  const handleCopySizesFromTeam1 = (teamId) => {
    const first = teams[0];
    if (!first || first.id === teamId) return;
    setTeams((prev) =>
      prev.map((t) =>
        t.id === teamId
          ? {
              ...t,
              productTypes: [...first.productTypes],
              grids: cloneGrids(first.grids),
            }
          : t
      )
    );
  };

  const handleTeamPhotoChange = (teamId, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const validationErr = validateMediaFile(file, 'image');
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError('');
    const previewUrl = URL.createObjectURL(file);
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== teamId) return t;
        if (t.pendingPhoto?.previewUrl) URL.revokeObjectURL(t.pendingPhoto.previewUrl);
        return { ...t, pendingPhoto: { file, previewUrl, name: file.name } };
      })
    );
  };

  const handleRemoveTeamPhoto = (teamId) => {
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== teamId) return t;
        if (t.pendingPhoto?.previewUrl) URL.revokeObjectURL(t.pendingPhoto.previewUrl);
        return { ...t, pendingPhoto: null };
      })
    );
  };

  const normalizedOrderInput = orderNumber.trim().toUpperCase();
  const normalizedBillInput = billNo.trim().toUpperCase();
  const duplicateOrderError =
    normalizedOrderInput &&
    orders.some((o) => String(o.id || '').toUpperCase() === normalizedOrderInput)
      ? `Order number ${normalizedOrderInput} already exists.`
      : '';
  const duplicateBillError =
    normalizedBillInput &&
    orders.some((o) => String(o.billNo || '').toUpperCase() === normalizedBillInput)
      ? `Bill no ${normalizedBillInput} already exists.`
      : '';

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (submitting) return;

    const cleanOrdNo = orderNumber.trim().toUpperCase();
    const cleanBillNo = billNo.trim().toUpperCase();
    if (!cleanOrdNo) {
      setError('Order number is required.');
      return;
    }
    if (!/^[A-Z0-9-]+$/.test(cleanOrdNo) || cleanOrdNo.length > 32) {
      setError('Order number may only contain letters, numbers, and hyphens (max 32 characters).');
      return;
    }
    if (cleanBillNo && (!/^[A-Z0-9-]+$/.test(cleanBillNo) || cleanBillNo.length > 32)) {
      setError('Bill no may only contain letters, numbers, and hyphens (max 32 characters).');
      return;
    }
    if (duplicateOrderError) {
      setError(duplicateOrderError);
      return;
    }
    if (duplicateBillError) {
      setError(duplicateBillError);
      return;
    }
    if (!resolvedPartyName) {
      setError('Please select or enter a Party name.');
      return;
    }
    if (customerMode === 'new') {
      if (normalizeIndianPhoneDigits(customerPhone).length !== 10) {
        setError('Enter a valid 10-digit mobile number for the new customer party.');
        return;
      }
    }
    if (!dueDate) {
      setError('Please choose a Delivery date.');
      return;
    }
    const emptyNameTeam = teams.find((t) => !String(t.name || '').trim());
    if (emptyNameTeam) {
      setError('Every team must have a name.');
      return;
    }
    if (grandTotal <= 0) {
      setError('Enter at least 1 piece in at least one team size table.');
      return;
    }
    if (exceedsDailyLimit) {
      setError(
        `Daily order limit exceeded for ${factoryBookingDate}. ${bookedPiecesForDate} / ${dailyLimit} pcs already booked (${remainingPieces} pcs remaining), and this event has ${grandTotal} pcs.`
      );
      return;
    }

    setError('');
    setSubmitting(true);
    setUploadStatus('');
    const uploadedPathsToCleanup = [];

    try {
      const photosToUpload = teams.filter((t) => Boolean(t.pendingPhoto?.file));
      const uploadedByTeamId = new Map();

      if (photosToUpload.length > 0) {
        for (let i = 0; i < photosToUpload.length; i += 1) {
          const team = photosToUpload[i];
          setUploadStatus(`Uploading photo for ${team.name} (${i + 1}/${photosToUpload.length})...`);
          const meta = await uploadOrderImage(cleanOrdNo, team.pendingPhoto.file);
          uploadedPathsToCleanup.push(meta.storagePath);
          uploadedByTeamId.set(team.id, meta);
        }
      }

      const payloadTeams = teams.map((team, idx) => {
        const garmentItems = team.productTypes.map((pt) => {
          const grid = team.grids?.[pt] || { half: {}, full: {} };
          const { grandTotal: gt } = computeSizeTotals(grid, garmentSizes);
          return {
            productType: pt,
            sizeGrid: grid,
            qty: gt,
          };
        });
        return {
          id: `team-${idx + 1}`,
          name: team.name.trim(),
          productTypes: [...team.productTypes],
          garmentItems,
          photo: uploadedByTeamId.get(team.id) || null,
        };
      });

      const activeProductSummary = PRODUCT_TYPES.filter((pt) => totalsByProduct[pt] > 0).join(' + ');
      const cleanTitle =
        eventTitle.trim() || `${resolvedPartyName} Event (${teams.length} Teams · ${activeProductSummary})`;

      if (!submitIdempotencyKeyRef.current) {
        submitIdempotencyKeyRef.current = createIdempotencyKey('evt');
      }

      setUploadStatus('Saving event order...');
      await onCreateOrder(
        {
          idempotencyKey: submitIdempotencyKeyRef.current,
          orderKind: 'event',
          orderNumber: cleanOrdNo,
          billNo: cleanBillNo,
          customerMode,
          ...(customerMode === 'existing'
            ? { customerId }
            : {
                partyName: resolvedPartyName,
                customerPhone: customerPhone.trim(),
                contactPerson: orderPlacedBy.trim() || resolvedPartyName,
                ...(customerEmail.trim() ? { customerEmail: customerEmail.trim() } : {}),
                ...(customerCity.trim() ? { customerCity: customerCity.trim() } : {}),
                customerSegment: 'Event Apparel',
              }),
          title: cleanTitle,
          designer: designer.trim(),
          cuttingMaster: cuttingMaster.trim(),
          orderPlacedBy: orderPlacedBy.trim() || resolvedPartyName,
          partyBookingDate,
          factoryBookingDate,
          dueDate,
          markUrgent,
          teams: payloadTeams,
          internalNotes: '',
        },
        { navigateTo: 'events' }
      );
      submitIdempotencyKeyRef.current = null;
    } catch (err) {
      uploadedPathsToCleanup.forEach((p) => deleteStorageObjectBestEffort(p));
      setError(extractFirebaseErrorMessage(err, 'Unable to create Event Order.'));
    } finally {
      setSubmitting(false);
      setUploadStatus('');
    }
  };

  const quickDates = [
    { label: 'Today', value: addDaysFromTodayISO(0) },
    { label: 'Tomorrow', value: addDaysFromTodayISO(1) },
    { label: 'In 3 days', value: addDaysFromTodayISO(3) },
    { label: 'In 10 days', value: addDaysFromTodayISO(10) },
  ];

  const partyOptions = customers.map((c) => ({
    value: c.id,
    label: `${c.name}${c.city ? ` (${c.city})` : ''}`,
    sublabel: [c.contactPerson, c.phone].filter(Boolean).join(' · '),
  }));

  const staffNameSet = new Set();
  staffList.forEach((s) => s?.name && staffNameSet.add(s.name.trim()));
  orders.forEach((o) => {
    if (o.designer) staffNameSet.add(o.designer.trim());
    if (o.cuttingMaster) staffNameSet.add(o.cuttingMaster.trim());
  });
  const staffOptions = Array.from(staffNameSet)
    .sort((a, b) => a.localeCompare(b))
    .map((n) => {
      const stf = staffList.find((s) => s.name === n);
      return { value: n, label: n, sublabel: stf?.department || undefined };
    });

  const formatShortSummaryDate = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return iso || '—';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  return (
    <div className="crm-stack">
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">New Event Order</h1>
          <p className="cmd-subtitle">
            One Order Number, one Bill Number, multiple teams with dynamic multi-page Athelitpro printing.
          </p>
        </div>
        {onCancel && (
          <Button variant="secondary" size="sm" onClick={onCancel} disabled={submitting}>
            Back to Events
          </Button>
        )}
      </div>

      {error && (
        <div className="ui-alert ui-alert--error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      {uploadStatus && (
        <div className="ui-alert ui-alert--info" role="status">
          <span>{uploadStatus}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="no-layout" autoComplete="off">
        <div className="no-main">
          {/* Card 1: Event & Party Booking */}
          <Card
            title="Event & Party Booking"
            actions={
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`no-pill-btn ${customerMode === 'existing' ? 'no-pill-btn--active' : ''}`}
                  onClick={() => setCustomerMode('existing')}
                >
                  Existing Party
                </button>
                <button
                  type="button"
                  className={`no-pill-btn ${customerMode === 'new' ? 'no-pill-btn--active' : ''}`}
                  onClick={() => setCustomerMode('new')}
                >
                  New Party
                </button>
              </div>
            }
          >
            <div className="crm-stack" style={{ gap: 14 }}>
              <div className="no-top-row">
                <Input
                  id="ev-title"
                  label="Event Title"
                  placeholder="e.g. Mumbai Premier Cricket League 2027"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                />
                <Input
                  id="ev-order-no"
                  label="Order Number"
                  placeholder="e.g. EVT-2410"
                  maxLength={32}
                  required
                  error={duplicateOrderError}
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                />
                <Input
                  id="ev-bill-no"
                  label="Bill No (Optional)"
                  placeholder="e.g. AP-1099"
                  maxLength={32}
                  error={duplicateBillError}
                  value={billNo}
                  onChange={(e) => setBillNo(e.target.value)}
                />
              </div>

              <div className="form-grid-2">
                {customerMode === 'existing' ? (
                  <SearchableSelect
                    id="ev-party-select"
                    label="Party Name"
                    value={customerId}
                    options={partyOptions}
                    placeholder="Type to search party..."
                    allowCustom={false}
                    onSelectOption={(opt) => {
                      setCustomerId(opt.value);
                      const found = customers.find((c) => c.id === opt.value);
                      if (found) setOrderPlacedBy(found.contactPerson || '');
                    }}
                    emptyText="No matching parties found"
                  />
                ) : (
                  <Input
                    id="ev-party-new"
                    label="Party Name"
                    placeholder="Enter organizer or club name"
                    value={newCustomerName}
                    onChange={(e) => setNewCustomerName(e.target.value)}
                  />
                )}
                <Input
                  id="ev-placed-by"
                  label="Order Placed By"
                  placeholder="Coordinator name"
                  value={orderPlacedBy}
                  onChange={(e) => setOrderPlacedBy(e.target.value)}
                />
              </div>

              {customerMode === 'new' && (
                <>
                  <div className="form-grid-2">
                    <Input
                      id="ev-party-phone"
                      type="tel"
                      label="Party Mobile Number (Customer Portal OTP)"
                      placeholder="+91 98204 11290"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                    />
                    <Input
                      id="ev-party-email"
                      type="email"
                      label="Party Email (optional)"
                      placeholder="contact@club.in"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                    />
                  </div>
                  <Input
                    id="ev-party-city"
                    label="City (optional)"
                    placeholder="Mumbai, MH"
                    value={customerCity}
                    onChange={(e) => setCustomerCity(e.target.value)}
                  />
                </>
              )}

              <div className="form-grid-2">
                <SearchableSelect
                  id="ev-designer"
                  label="Designer"
                  value={designer}
                  options={staffOptions}
                  placeholder="Type or select designer..."
                  allowCustom={true}
                  onChange={setDesigner}
                />
                <SearchableSelect
                  id="ev-cutting-master"
                  label="Cutting Master"
                  value={cuttingMaster}
                  options={staffOptions}
                  placeholder="Type or select cutting master..."
                  allowCustom={true}
                  onChange={setCuttingMaster}
                />
              </div>

              <div className="form-grid-2">
                <Input
                  id="ev-party-date"
                  type="date"
                  label="Party Booking Date"
                  value={partyBookingDate}
                  onChange={(e) => setPartyBookingDate(e.target.value)}
                />
                <Input
                  id="ev-factory-date"
                  type="date"
                  label="Factory Booking Date"
                  value={factoryBookingDate}
                  onChange={(e) => setFactoryBookingDate(e.target.value)}
                />
              </div>

              <div className="ui-field">
                <span className="ui-field__label">Delivery Date</span>
                <div className="no-quick-pills">
                  {quickDates.map((qd) => (
                    <button
                      key={qd.label}
                      type="button"
                      className={`no-pill-btn ${dueDate === qd.value ? 'no-pill-btn--active' : ''}`}
                      onClick={() => setDueDate(qd.value)}
                    >
                      {qd.label}
                    </button>
                  ))}
                  <input
                    id="ev-due-date"
                    type="date"
                    className="ui-input ui-input--sm"
                    style={{ width: 165 }}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="no-priority-box">
                <div>
                  <div className="no-priority-box__label">
                    Auto priority:{' '}
                    <span style={{ color: 'var(--color-blue-primary)' }}>{finalPriority}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--color-ink-secondary)', marginTop: 2 }}>
                    Calculated from event delivery date.
                  </div>
                </div>
                <label htmlFor="ev-mark-urgent" className="no-switch">
                  <input
                    id="ev-mark-urgent"
                    type="checkbox"
                    className="no-switch__input"
                    checked={markUrgent}
                    onChange={(e) => setMarkUrgent(e.target.checked)}
                  />
                  <span className="no-switch__track" aria-hidden="true" />
                  <span>Mark urgent anyway</span>
                </label>
              </div>
            </div>
          </Card>

          {/* Card 2: Teams & Garment Matrices */}
          <Card
            title={`Teams Breakdown (${teams.length} ${teams.length === 1 ? 'Team' : 'Teams'})`}
            actions={
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setExpandedIds(new Set(teams.map((t) => t.id)))}
                >
                  Expand All
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setExpandedIds(new Set())}
                >
                  Collapse All
                </Button>
              </div>
            }
          >
            <div className="crm-stack" style={{ gap: 16 }}>
              {/* Controls bar */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: 12,
                  borderRadius: 12,
                  border: '1px solid var(--color-border)',
                  background: '#f8fafc',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                  <Input
                    id="ev-team-count"
                    type="number"
                    size="sm"
                    label={`Number of Teams (1–${EVENT_MAX_TEAMS})`}
                    style={{ width: 95 }}
                    value={teamCountInput}
                    onChange={(e) => setTeamCountInput(e.target.value)}
                  />
                  <Button type="button" variant="secondary" size="sm" onClick={handleApplyTeamCount}>
                    Set Count
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleAddTeam}
                    disabled={teams.length >= EVENT_MAX_TEAMS}
                  >
                    <Plus size={14} />
                    <span>Add Team</span>
                  </Button>
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                    color: 'var(--color-ink-primary)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={applyProductsToAll}
                    onChange={(e) => setApplyProductsToAll(e.target.checked)}
                  />
                  <span>Apply products to all teams</span>
                </label>
              </div>

              {applyProductsToAll && (
                <div className="ui-field">
                  <span className="ui-field__label">Event Garment Types (applies to every team)</span>
                  <div className="no-type-grid-4">
                    {PRODUCT_TYPES.map((type) => {
                      const active = globalProductTypes.includes(type);
                      return (
                        <button
                          key={type}
                          type="button"
                          className={`no-type-card ${active ? 'no-type-card--active' : ''}`}
                          style={{ alignItems: 'center', padding: '10px 12px' }}
                          onClick={() => handleToggleGlobalProduct(type)}
                        >
                          <span className="no-type-card__icon" style={{ width: 28, height: 28 }}>
                            <ProductTypeIcon type={type} size={15} />
                          </span>
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
                            {type}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Team Accordion List */}
              <div className="crm-stack" style={{ gap: 10 }}>
                {teams.map((team, idx) => {
                  const isOpen = expandedIds.has(team.id);
                  const teamQty = computeTeamTotal(team, garmentSizes);
                  return (
                    <div
                      key={team.id}
                      style={{
                        border: '1px solid var(--color-border-strong)',
                        borderRadius: 12,
                        background: '#ffffff',
                        overflow: 'hidden',
                      }}
                    >
                      {/* Team Header */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '10px 12px',
                          background: isOpen ? '#eef4ff' : '#f8fafc',
                          borderBottom: isOpen ? '1px solid var(--color-border)' : 'none',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 200px', minWidth: 0 }}>
                          <Badge tone="neutral">T{idx + 1}</Badge>
                          <input
                            type="text"
                            className="ui-input ui-input--sm"
                            style={{ maxWidth: 240, fontWeight: 700 }}
                            value={team.name}
                            maxLength={100}
                            placeholder={`Team ${idx + 1}`}
                            aria-label={`Team ${idx + 1} name`}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              setTeams((prev) =>
                                prev.map((t) => (t.id === team.id ? { ...t, name: nextName } : t))
                              );
                            }}
                          />
                          <Badge tone={teamQty > 0 ? 'blue' : 'neutral'}>{teamQty} pcs</Badge>
                          {team.pendingPhoto && <Badge tone="success">Photo</Badge>}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {idx > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCopySizesFromTeam1(team.id)}
                              title="Copy garment selection and sizes from Team 1"
                            >
                              <Copy size={13} />
                              <span>Copy Team 1</span>
                            </Button>
                          )}
                          {teams.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveTeam(team.id)}
                              aria-label={`Remove ${team.name}`}
                            >
                              <Trash2 size={14} color="#dc2626" />
                            </Button>
                          )}
                          <button
                            type="button"
                            className="ui-icon-btn"
                            onClick={() => toggleExpand(team.id)}
                            aria-label={isOpen ? `Collapse ${team.name}` : `Expand ${team.name}`}
                          >
                            {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="crm-stack" style={{ padding: 14, gap: 14 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between' }}>
                            {/* Optional Team Photo (1 per team) */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              {team.pendingPhoto?.previewUrl ? (
                                <div style={{ position: 'relative', width: 72, height: 52, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--color-border)' }}>
                                  <img
                                    src={team.pendingPhoto.previewUrl}
                                    alt={team.name}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTeamPhoto(team.id)}
                                    aria-label={`Remove photo for ${team.name}`}
                                    style={{
                                      position: 'absolute',
                                      top: 2,
                                      right: 2,
                                      width: 18,
                                      height: 18,
                                      borderRadius: '999px',
                                      border: 'none',
                                      background: 'rgba(15,23,42,0.78)',
                                      color: '#fff',
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      padding: 0,
                                    }}
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              ) : (
                                <label
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 7,
                                    padding: '8px 12px',
                                    borderRadius: 10,
                                    border: '1.5px dashed var(--color-border-strong)',
                                    background: '#f8fafc',
                                    fontSize: 12.5,
                                    fontWeight: 600,
                                    color: 'var(--color-ink-secondary)',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Upload size={14} color="var(--color-blue-primary)" />
                                  <span>Upload Team Photo (optional)</span>
                                  <input
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    className="sr-only"
                                    onChange={(e) => handleTeamPhotoChange(team.id, e)}
                                  />
                                </label>
                              )}
                            </div>

                            {/* Per-team product toggles when global toggle is OFF */}
                            {!applyProductsToAll && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {PRODUCT_TYPES.map((pt) => {
                                  const active = team.productTypes.includes(pt);
                                  return (
                                    <button
                                      key={pt}
                                      type="button"
                                      className={`no-pill-btn ${active ? 'no-pill-btn--active' : ''}`}
                                      onClick={() => handleToggleTeamProduct(team.id, pt)}
                                    >
                                      {pt}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* Garment Size Grids */}
                          {team.productTypes.map((pt) => {
                            const grid = team.grids?.[pt] || { half: {}, full: {} };
                            const totals = computeSizeTotals(grid, garmentSizes);
                            const isBottomWear = pt === 'Tracks' || pt === 'Shorts';
                            const row1Label = isBottomWear ? 'WAIST' : 'HALF';
                            const row2Label = isBottomWear ? 'T-SHIRT' : 'FULL';

                            return (
                              <div key={pt} className="ui-field">
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                                  <span className="ui-field__label" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <ProductTypeIcon type={pt} size={13} />
                                    <span>{pt}</span>
                                  </span>
                                  <Badge tone={totals.grandTotal > 0 ? 'blue' : 'neutral'}>
                                    {totals.grandTotal} pcs
                                  </Badge>
                                </div>
                                <div className="size-matrix-wrap">
                                  <table className="size-matrix">
                                    <thead>
                                      <tr>
                                        <th className="size-matrix__row-label">Size</th>
                                        {garmentSizes.map((sz) => (
                                          <th key={sz}>{sz}</th>
                                        ))}
                                        <th>Total</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      <tr>
                                        <td className="size-matrix__row-label">{row1Label}</td>
                                        {garmentSizes.map((sz) => (
                                          <td key={sz}>
                                            <input
                                              type="number"
                                              min="0"
                                              className="size-matrix__input"
                                              value={grid.half?.[sz] ?? ''}
                                              onChange={(e) =>
                                                handleTeamSizeChange(team.id, pt, 'half', sz, e.target.value)
                                              }
                                            />
                                          </td>
                                        ))}
                                        <td style={{ fontWeight: 600 }}>
                                          {garmentSizes.reduce((s, sz) => s + (Number(grid.half?.[sz]) || 0), 0)}
                                        </td>
                                      </tr>
                                      <tr>
                                        <td className="size-matrix__row-label">{row2Label}</td>
                                        {garmentSizes.map((sz) => (
                                          <td key={sz}>
                                            <input
                                              type="number"
                                              min="0"
                                              className="size-matrix__input"
                                              value={grid.full?.[sz] ?? ''}
                                              onChange={(e) =>
                                                handleTeamSizeChange(team.id, pt, 'full', sz, e.target.value)
                                              }
                                            />
                                          </td>
                                        ))}
                                        <td style={{ fontWeight: 600 }}>
                                          {garmentSizes.reduce((s, sz) => s + (Number(grid.full?.[sz]) || 0), 0)}
                                        </td>
                                      </tr>
                                      <tr className="size-matrix__total-row">
                                        <td className="size-matrix__row-label">Total</td>
                                        {garmentSizes.map((sz) => (
                                          <td key={sz}>{totals.perSize[sz] || ''}</td>
                                        ))}
                                        <td className="size-matrix__grand">{totals.grandTotal}</td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>
        </div>

        {/* Sticky Event Summary */}
        <aside className="no-summary-card no-summary-card--v2">
          <div className="os-hero">
            <div>
              <h2 className="os-hero__title">Event Summary</h2>
              <p className="os-hero__sub">1 Event = 1 Order in Production</p>
            </div>
            <div className="os-hero__id">
              <span className="os-hero__ord">{orderNumber || 'EVT-—'}</span>
              <span className="os-hero__bill">Bill No. {billNo || '—'}</span>
            </div>
            <div className="os-hero__pills">
              <span className="os-hero__pill os-hero__pill--blue">
                <Users size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                {teams.length} {teams.length === 1 ? 'Team' : 'Teams'}
              </span>
              <span className={`os-hero__pill ${finalPriority === 'Urgent' ? 'os-hero__pill--urgent' : ''}`}>
                {finalPriority} Priority
              </span>
            </div>
          </div>

          <div className="os-body">
            <div className="os-kv-list">
              <div className="os-kv-row">
                <span>Party Name</span>
                <strong>{resolvedPartyName || 'Not entered'}</strong>
              </div>
              {PRODUCT_TYPES.map((pt) =>
                totalsByProduct[pt] > 0 ? (
                  <div key={pt} className="os-kv-row">
                    <span>{pt}</span>
                    <strong>{totalsByProduct[pt].toLocaleString()} pcs</strong>
                  </div>
                ) : null
              )}
              <div className="os-kv-row">
                <span>Designer</span>
                <strong>{designer || '—'}</strong>
              </div>
              <div className="os-kv-row">
                <span>Cutting Master</span>
                <strong>{cuttingMaster || '—'}</strong>
              </div>
            </div>

            <div className="os-divider" />

            <div className="os-kv-list">
              <div className="os-kv-row">
                <span>Party Booking</span>
                <strong>{formatShortSummaryDate(partyBookingDate)}</strong>
              </div>
              <div className="os-kv-row">
                <span>Factory Booking</span>
                <strong>{formatShortSummaryDate(factoryBookingDate)}</strong>
              </div>
              <div className="os-kv-row">
                <span>Delivery Date</span>
                <strong style={{ color: 'var(--color-blue-primary)' }}>
                  {formatShortSummaryDate(dueDate)}
                </strong>
              </div>
            </div>

            {dailyLimit !== null && (
              <>
                <div className="os-divider" />
                <div>
                  <div className="os-qty-box__top" style={{ fontSize: 12.5 }}>
                    <span style={{ fontWeight: 700 }}>Daily Limit ({factoryBookingDate})</span>
                    <span
                      style={{
                        fontWeight: 800,
                        color: exceedsDailyLimit ? '#b91c1c' : 'var(--color-ink-primary)',
                      }}
                    >
                      {bookedPiecesForDate + grandTotal} / {dailyLimit} pcs
                    </span>
                  </div>
                  <div style={{ height: 6, borderRadius: 9999, background: '#e2e8f0', overflow: 'hidden', margin: '8px 0' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.min(100, Math.round(((bookedPiecesForDate + grandTotal) / dailyLimit) * 100))}%`,
                        background: exceedsDailyLimit ? '#dc2626' : 'var(--color-blue-primary)',
                      }}
                    />
                  </div>
                  <div className="os-qty-box__sub" style={{ color: exceedsDailyLimit ? '#b91c1c' : undefined }}>
                    {exceedsDailyLimit
                      ? `Exceeds daily limit by ${(bookedPiecesForDate + grandTotal - dailyLimit).toLocaleString()} pcs.`
                      : `${bookedPiecesForDate} booked · ${remainingPieces} pcs remaining.`}
                  </div>
                </div>
              </>
            )}

            <div className={grandTotal === 0 ? 'os-qty-card--warn' : 'os-qty-card--ok'}>
              <div className="os-qty-box__top" style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>Event Total</span>
                <span
                  style={{
                    fontSize: 28,
                    fontWeight: 800,
                    lineHeight: 1,
                    color: grandTotal === 0 ? '#92400e' : 'var(--color-blue-primary)',
                  }}
                >
                  {grandTotal.toLocaleString()}
                </span>
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                {grandTotal === 0
                  ? 'Enter quantities inside teams to save.'
                  : `Tracks together across all ${stages.length} stages as 1 single order.`}
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={submitting}
                disabled={submitting || exceedsDailyLimit}
                style={{ borderRadius: '10px', marginTop: 12 }}
              >
                <Save size={16} />
                <span>{submitting ? 'Saving Event...' : 'Save Event Order'}</span>
              </Button>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}
