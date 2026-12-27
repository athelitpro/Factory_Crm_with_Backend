import React, { useState, useEffect, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Flag,
  Users,
  Layers,
  User,
  Calendar,
  Truck,
  Box,
  Save,
  Upload,
  X,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { ProductTypeIcon } from '../components/ui/ProductTypeIcon';
import {
  CUSTOMER_SEGMENTS,
  PRODUCT_TYPES,
  GARMENT_SIZES,
  computeSizeTotals,
  normalizeIndianPhoneDigits,
} from '../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';
import { addDaysFromTodayISO, validateMediaFile } from '../services/crmRepository';
import {
  createIdempotencyKey,
  factoryApi,
  uploadOrderImage,
} from '../services/firebaseRepository';

export function NewOrderView({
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
  const [customerMode, setCustomerMode] = useState(customers.length > 0 ? 'existing' : 'new');
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerCity, setCustomerCity] = useState('');
  const [customerSegment, setCustomerSegment] = useState('Apparel Partner');

  const [orderPlacedBy, setOrderPlacedBy] = useState(customers[0]?.contactPerson || '');
  const [designer, setDesigner] = useState(staffList[1]?.name || staffList[0]?.name || '');
  const [cuttingMaster, setCuttingMaster] = useState(staffList[2]?.name || staffList[0]?.name || '');

  const [partyBookingDate, setPartyBookingDate] = useState(addDaysFromTodayISO(0));
  const [factoryBookingDate, setFactoryBookingDate] = useState(addDaysFromTodayISO(0));
  const [dueDate, setDueDate] = useState(addDaysFromTodayISO(7));
  const [markUrgent, setMarkUrgent] = useState(false);

  const [selectedTypes, setSelectedTypes] = useState(['T-shirt']);
  const [orderTitle, setOrderTitle] = useState('');
  const [sizeGridsByType, setSizeGridsByType] = useState({
    'T-shirt': { half: {}, full: {} },
    Tracks: { half: {}, full: {} },
    Shorts: { half: {}, full: {} },
    Jacket: { half: {}, full: {} },
  });

  const [pendingImages, setPendingImages] = useState([]); // [{ id, file, previewUrl, name }]
  const [uploadProgress, setUploadProgress] = useState(0);

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const numbersDirtyRef = useRef(false);
  const submitIdempotencyKeyRef = useRef(null);

  const loadPreviewNumbers = async (force = false) => {
    try {
      const res = await factoryApi.previewNextNumbers();
      if (force || !numbersDirtyRef.current) {
        if (res?.nextOrderNumber) setOrderNumber(res.nextOrderNumber);
        if (res?.nextBillNumber) setBillNo(res.nextBillNumber);
      }
    } catch {
      // Numbers will be allocated server-side even if preview is skipped
    }
  };

  const pendingImagesRef = useRef([]);
  pendingImagesRef.current = pendingImages;

  useEffect(() => {
    loadPreviewNumbers(false);
    return () => {
      pendingImagesRef.current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  // Live auto-refresh if another operator claims the previewed order/bill number while this form is open
  useEffect(() => {
    if (numbersDirtyRef.current || submitting || !orderNumber) return;
    const cleanOrd = orderNumber.trim().toUpperCase();
    const cleanBill = billNo.trim().toUpperCase();
    const taken = orders.some(
      (o) =>
        String(o.id || '').toUpperCase() === cleanOrd ||
        (cleanBill && String(o.billNo || '').toUpperCase() === cleanBill)
    );
    if (taken) {
      loadPreviewNumbers(false);
    }
  }, [orders, orderNumber, billNo, submitting]);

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

  const garmentBreakdowns = selectedTypes.map((type) => {
    const grid = sizeGridsByType[type] || { half: {}, full: {} };
    const totals = computeSizeTotals(grid, garmentSizes);
    return { productType: type, sizeGrid: grid, ...totals };
  });

  const grandTotal = garmentBreakdowns.reduce((sum, g) => sum + g.grandTotal, 0);

  const rawDailyLimit = Number(factorySettings?.dailyCapacityUnits);
  const dailyLimit = Number.isFinite(rawDailyLimit) && rawDailyLimit > 0 ? rawDailyLimit : null;
  const bookedPiecesForDate = orders
    .filter((o) => (o.factoryBookingDate || '') === factoryBookingDate)
    .reduce((sum, o) => sum + (Number(o.totalQty) || 0), 0);
  const remainingPieces = dailyLimit !== null ? Math.max(0, dailyLimit - bookedPiecesForDate) : null;
  const exceedsDailyLimit =
    dailyLimit !== null && grandTotal > 0 && bookedPiecesForDate + grandTotal > dailyLimit;

  const combinedSizeGrid = { half: {}, full: {} };
  garmentSizes.forEach((sz) => {
    combinedSizeGrid.half[sz] = garmentBreakdowns.reduce(
      (sum, g) => sum + (Number(g.sizeGrid.half?.[sz]) || 0),
      0
    );
    combinedSizeGrid.full[sz] = garmentBreakdowns.reduce(
      (sum, g) => sum + (Number(g.sizeGrid.full?.[sz]) || 0),
      0
    );
  });

  const toggleProductType = (type) => {
    setSelectedTypes((prev) => {
      if (prev.includes(type)) {
        if (prev.length === 1) return prev;
        return prev.filter((t) => t !== type);
      }
      return [...prev, type];
    });
  };

  let autoPriority = 'Normal';
  if (dueDate) {
    if (dueDate <= addDaysFromTodayISO(1)) autoPriority = 'Urgent';
    else if (dueDate <= addDaysFromTodayISO(3)) autoPriority = 'High';
  }
  const finalPriority = markUrgent ? 'Urgent' : autoPriority;

  const handleSelectCustomer = (id) => {
    setCustomerId(id);
    const found = customers.find((c) => c.id === id);
    if (found) {
      setOrderPlacedBy(found.contactPerson || '');
    }
  };

  const handleSizeChange = (type, rowKey, size, val) => {
    const num = val === '' ? '' : Math.max(0, parseInt(val, 10) || 0);
    setSizeGridsByType((prev) => ({
      ...prev,
      [type]: {
        ...(prev[type] || { half: {}, full: {} }),
        [rowKey]: {
          ...((prev[type] && prev[type][rowKey]) || {}),
          [size]: num,
        },
      },
    }));
  };

  const clearSelectedImages = () => {
    setPendingImages((prev) => {
      prev.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
    setUploadProgress(0);
  };

  const removeSelectedImage = (id) => {
    setPendingImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleClear = () => {
    numbersDirtyRef.current = false;
    submitIdempotencyKeyRef.current = null;
    loadPreviewNumbers(true);
    setCustomerMode(customers.length > 0 ? 'existing' : 'new');
    setCustomerId(customers[0]?.id || '');
    setNewCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setCustomerCity('');
    setCustomerSegment('Apparel Partner');
    setOrderPlacedBy(customers[0]?.contactPerson || '');
    setPartyBookingDate(addDaysFromTodayISO(0));
    setFactoryBookingDate(addDaysFromTodayISO(0));
    setDueDate(addDaysFromTodayISO(7));
    setMarkUrgent(false);
    setSelectedTypes(['T-shirt']);
    setOrderTitle('');
    setSizeGridsByType({
      'T-shirt': { half: {}, full: {} },
      Tracks: { half: {}, full: {} },
      Shorts: { half: {}, full: {} },
      Jacket: { half: {}, full: {} },
    });
    clearSelectedImages();
    setError('');
  };

  const handleDesignUpload = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = 3 - pendingImages.length;
    if (remainingSlots <= 0) {
      setError('You can upload at most 3 design images per order.');
      e.target.value = '';
      return;
    }

    const chosen = files.slice(0, remainingSlots);
    const nextItems = [];
    for (const file of chosen) {
      const validationErr = validateMediaFile(file, 'image');
      if (validationErr) {
        setError(validationErr);
        e.target.value = '';
        return;
      }
      nextItems.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        name: file.name,
      });
    }

    setError(
      files.length > remainingSlots
        ? 'Maximum 3 design images allowed per order. Extra files were skipped.'
        : ''
    );
    setPendingImages((prev) => [...prev, ...nextItems]);
    e.target.value = '';
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (submitting) return;

    let cleanOrdNo = orderNumber.trim().toUpperCase();
    let cleanBillNo = billNo.trim().toUpperCase();
    if (!cleanOrdNo || !cleanBillNo) {
      setError('Order number and Bill no are required.');
      return;
    }
    if (numbersDirtyRef.current && orders.some((o) => o.id.toUpperCase() === cleanOrdNo)) {
      setError(
        `Order number ${cleanOrdNo} has already been assigned to another order. Please enter a different order number.`
      );
      return;
    }
    if (!resolvedPartyName) {
      setError('Please select or enter a Party name.');
      return;
    }
    if (customerMode === 'new') {
      const phoneDigits = normalizeIndianPhoneDigits(customerPhone);
      if (phoneDigits.length !== 10) {
        setError('Enter a valid 10-digit mobile number for the new customer party.');
        return;
      }
    }
    if (!dueDate) {
      setError('Please choose a Delivery date.');
      return;
    }
    if (grandTotal <= 0) {
      setError('Enter at least 1 piece in the size breakdown table.');
      return;
    }
    if (exceedsDailyLimit) {
      setError(
        `Daily order limit exceeded for ${factoryBookingDate}. ${bookedPiecesForDate} / ${dailyLimit} pcs already booked (${remainingPieces} pcs remaining), and this order has ${grandTotal} pcs. Change the daily order limit in Admin Settings to place this order.`
      );
      return;
    }

    const productSummaryLabel = selectedTypes.join(' + ');
    const cleanTitle = orderTitle.trim() || `${resolvedPartyName} ${productSummaryLabel}`;

    const items = garmentBreakdowns
      .filter((g) => g.grandTotal > 0)
      .map((g, i) => {
        const prefix =
          g.productType === 'T-shirt'
            ? 'AP-TSH'
            : g.productType === 'Tracks'
            ? 'AP-TRK'
            : g.productType === 'Shorts'
            ? 'AP-SHT'
            : 'AP-JKT';
        return {
          sku: `${prefix}-0${i + 1}`,
          name: g.productType,
          productType: g.productType,
          qty: g.grandTotal,
          sizeGrid: g.sizeGrid,
        };
      });

    setError('');
    setSubmitting(true);
    setUploadProgress(0);

    try {
      const attemptCreate = async (targetOrdNo, targetBillNo, idemKey, { autoAllocate = false } = {}) => {
        const uploadedMetas = [];
        if (pendingImages.length > 0) {
          for (let i = 0; i < pendingImages.length; i += 1) {
            const meta = await uploadOrderImage(targetOrdNo, pendingImages[i].file, (pct) => {
              const overall = Math.round(((i + pct / 100) / pendingImages.length) * 100);
              setUploadProgress(overall);
            });
            uploadedMetas.push(meta);
          }
        }

        const payload = {
          idempotencyKey: idemKey,
          ...(autoAllocate && uploadedMetas.length === 0
            ? {}
            : {
                orderNumber: targetOrdNo,
                billNo: targetBillNo,
              }),
          customerMode,
          ...(customerMode === 'existing'
            ? { customerId }
            : {
                partyName: resolvedPartyName,
                customerPhone: customerPhone.trim(),
                contactPerson: orderPlacedBy.trim() || resolvedPartyName,
                ...(customerEmail.trim() ? { customerEmail: customerEmail.trim() } : {}),
                ...(customerCity.trim() ? { customerCity: customerCity.trim() } : {}),
                customerSegment,
              }),
          productTypes: selectedTypes,
          title: cleanTitle,
          designer: designer.trim(),
          cuttingMaster: cuttingMaster.trim(),
          orderPlacedBy: orderPlacedBy.trim() || resolvedPartyName,
          partyBookingDate,
          factoryBookingDate,
          dueDate,
          markUrgent,
          sizeGrid: combinedSizeGrid,
          garmentItems: garmentBreakdowns.map((g) => ({
            productType: g.productType,
            sizeGrid: g.sizeGrid,
            qty: g.grandTotal,
          })),
          items,
          internalNotes: '',
          ...(uploadedMetas.length > 0
            ? {
                designImage: uploadedMetas[0].url,
                designImageName: uploadedMetas[0].label,
                designImageMeta: uploadedMetas[0],
                images: uploadedMetas,
              }
            : {}),
        };

        await onCreateOrder(payload);
      };

      const autoAllocate = !numbersDirtyRef.current;

      // If user did not manually override order/bill numbers, refresh right before upload & submit
      if (autoAllocate) {
        try {
          const fresh = await factoryApi.previewNextNumbers();
          if (fresh?.nextOrderNumber) {
            cleanOrdNo = fresh.nextOrderNumber;
            setOrderNumber(cleanOrdNo);
          }
          if (fresh?.nextBillNumber) {
            cleanBillNo = fresh.nextBillNumber;
            setBillNo(cleanBillNo);
          }
        } catch {
          // Proceed; server will allocate atomically if no image is attached
        }
      }

      if (!submitIdempotencyKeyRef.current) {
        submitIdempotencyKeyRef.current = createIdempotencyKey('ord');
      }

      let lastErr = null;
      const maxAttempts = autoAllocate ? 3 : 1;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          await attemptCreate(cleanOrdNo, cleanBillNo, submitIdempotencyKeyRef.current, {
            autoAllocate,
          });
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          const isAlreadyExists = String(err?.code || '').includes('already-exists');
          if (isAlreadyExists && autoAllocate && attempt < maxAttempts - 1) {
            const fresh = await factoryApi.previewNextNumbers();
            cleanOrdNo = fresh?.nextOrderNumber || cleanOrdNo;
            cleanBillNo = fresh?.nextBillNumber || cleanBillNo;
            setOrderNumber(cleanOrdNo);
            setBillNo(cleanBillNo);
            submitIdempotencyKeyRef.current = createIdempotencyKey('ord');
            continue;
          }
          if (isAlreadyExists) {
            throw new Error(
              `Order number ${cleanOrdNo} or Bill ${cleanBillNo} was just assigned to another order. Please update the number or clear it to auto-assign.`
            );
          }
          throw err;
        }
      }
      if (lastErr) throw lastErr;
      submitIdempotencyKeyRef.current = null;
    } catch (err) {
      setError(extractFirebaseErrorMessage(err, 'Unable to create order.'));
    } finally {
      setSubmitting(false);
    }
  };

  const quickDates = [
    { label: 'Today', value: addDaysFromTodayISO(0) },
    { label: 'Tomorrow', value: addDaysFromTodayISO(1) },
    { label: 'In 3 days', value: addDaysFromTodayISO(3) },
    { label: 'In a week', value: addDaysFromTodayISO(7) },
  ];

  return (
    <div className="crm-stack">
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">New order</h1>
          <p className="cmd-subtitle">
            Book party, production dates, product type, and size breakdown.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Button variant="ghost" size="sm" onClick={handleClear} disabled={submitting}>
            Clear form
          </Button>
          {onCancel && (
            <Button variant="secondary" size="sm" onClick={onCancel} disabled={submitting}>
              Back to Orders
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="ui-alert ui-alert--error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="no-layout">
        <div className="no-main">
          {/* Card 1: Order & Party Booking */}
          <Card
            title="Order & Party Booking"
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
              <Input
                id="no-order-title"
                label="Order Title"
                placeholder="e.g. Matchday Sublimated Kit (T-shirt, Shorts & Tracks)"
                value={orderTitle}
                onChange={(e) => setOrderTitle(e.target.value)}
              />

              <div className="form-grid-2">
                <Input
                  id="no-order-no"
                  label="Order Number"
                  placeholder="ORD-2409"
                  value={orderNumber}
                  onChange={(e) => {
                    numbersDirtyRef.current = true;
                    setOrderNumber(e.target.value);
                  }}
                />
                <Input
                  id="no-bill-no"
                  label="Bill No"
                  placeholder="AP-1089"
                  value={billNo}
                  onChange={(e) => {
                    numbersDirtyRef.current = true;
                    setBillNo(e.target.value);
                  }}
                />
              </div>

              <div className="form-grid-2">
                {customerMode === 'existing' ? (
                  <div className="ui-field">
                    <label className="ui-field__label" htmlFor="no-party-select">
                      Party Name
                    </label>
                    <select
                      id="no-party-select"
                      className="ui-input ui-select"
                      value={customerId}
                      onChange={(e) => handleSelectCustomer(e.target.value)}
                    >
                      {customers.length === 0 ? (
                        <option value="">No registered customers yet — switch to New Party</option>
                      ) : (
                        customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.city || 'India'})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                ) : (
                  <Input
                    id="no-party-new"
                    label="Party Name"
                    placeholder="Enter party or brand name"
                    value={newCustomerName}
                    onChange={(e) => setNewCustomerName(e.target.value)}
                  />
                )}

                <Input
                  id="no-placed-by"
                  label="Order Placed By"
                  placeholder="Contact or coordinator name"
                  value={orderPlacedBy}
                  onChange={(e) => setOrderPlacedBy(e.target.value)}
                />
              </div>

              {customerMode === 'new' && (
                <>
                  <div className="form-grid-2">
                    <Input
                      id="no-party-phone"
                      type="tel"
                      label="Party Mobile Number (Required for Customer Portal)"
                      placeholder="+91 98204 11290"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                    />
                    <Input
                      id="no-party-email"
                      type="email"
                      label="Party Email (optional)"
                      placeholder="contact@party.in"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                    />
                  </div>
                  <div className="form-grid-2">
                    <Input
                      id="no-party-city"
                      label="City (optional)"
                      placeholder="Mumbai, MH"
                      value={customerCity}
                      onChange={(e) => setCustomerCity(e.target.value)}
                    />
                    <div className="ui-field">
                      <label className="ui-field__label" htmlFor="no-party-segment">
                        Customer Segment
                      </label>
                      <select
                        id="no-party-segment"
                        className="ui-input ui-select"
                        value={customerSegment}
                        onChange={(e) => setCustomerSegment(e.target.value)}
                      >
                        {CUSTOMER_SEGMENTS.map((seg) => (
                          <option key={seg} value={seg}>
                            {seg}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div className="form-grid-2">
                <Input
                  id="no-designer"
                  label="Designer"
                  value={designer}
                  onChange={(e) => setDesigner(e.target.value)}
                />
                <Input
                  id="no-cutting-master"
                  label="Cutting Master"
                  value={cuttingMaster}
                  onChange={(e) => setCuttingMaster(e.target.value)}
                />
              </div>

              <div className="form-grid-2">
                <Input
                  id="no-party-booking-date"
                  type="date"
                  label="Party Booking Date"
                  value={partyBookingDate}
                  onChange={(e) => setPartyBookingDate(e.target.value)}
                />
                <Input
                  id="no-factory-booking-date"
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
                    id="no-due-date"
                    type="date"
                    className="ui-input ui-input--sm"
                    style={{ width: 165 }}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    aria-label="Delivery date"
                  />
                </div>
              </div>

              <div className="no-priority-box">
                <div>
                  <div className="no-priority-box__label">
                    Auto Priority ·{' '}
                    <span style={{ color: 'var(--color-blue-primary)' }}>{finalPriority}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--color-ink-secondary)', marginTop: 2 }}>
                    Calculated from delivery date.
                  </div>
                </div>
                <label
                  htmlFor="no-mark-urgent"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    fontSize: 13,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    id="no-mark-urgent"
                    type="checkbox"
                    checked={markUrgent}
                    onChange={(e) => setMarkUrgent(e.target.checked)}
                  />
                  <span>Mark urgent anyway</span>
                </label>
              </div>
            </div>
          </Card>

          {/* Card 2: Product Types & Size Breakdown */}
          <Card title="Product & Size Breakdown">
            <div className="crm-stack" style={{ gap: 16 }}>
              <div className="ui-field">
                <span className="ui-field__label">Product Types (select one or more)</span>
                <div className="no-type-grid-4">
                  {PRODUCT_TYPES.map((type) => {
                    const active = selectedTypes.includes(type);
                    return (
                      <button
                        key={type}
                        type="button"
                        className={`no-type-card ${active ? 'no-type-card--active' : ''}`}
                        style={{ alignItems: 'center', padding: '12px 14px' }}
                        onClick={() => toggleProductType(type)}
                      >
                        <span className="no-type-card__icon" style={{ width: 30, height: 30 }}>
                          <ProductTypeIcon type={type} size={16} />
                        </span>
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
                          {type}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {garmentBreakdowns.map((garment) => {
                const isBottomWear =
                  garment.productType === 'Tracks' || garment.productType === 'Shorts';
                const row1Label = isBottomWear ? 'WAIST' : 'HALF';
                const row2Label = isBottomWear ? 'T-SHIRT' : 'FULL';
                return (
                <div key={garment.productType} className="ui-field">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <span className="ui-field__label" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <ProductTypeIcon type={garment.productType} size={14} />
                      <span>{garment.productType} · Size Sheet</span>
                    </span>
                    <Badge tone={garment.grandTotal > 0 ? 'blue' : 'neutral'}>
                      {garment.grandTotal} pcs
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
                                value={garment.sizeGrid.half[sz] ?? ''}
                                onChange={(e) => handleSizeChange(garment.productType, 'half', sz, e.target.value)}
                                aria-label={`${garment.productType} ${row1Label.toLowerCase()} size ${sz}`}
                              />
                            </td>
                          ))}
                          <td style={{ fontWeight: 600 }}>
                            {garmentSizes.reduce((s, sz) => s + (Number(garment.sizeGrid.half[sz]) || 0), 0)}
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
                                value={garment.sizeGrid.full[sz] ?? ''}
                                onChange={(e) => handleSizeChange(garment.productType, 'full', sz, e.target.value)}
                                aria-label={`${garment.productType} ${row2Label.toLowerCase()} size ${sz}`}
                              />
                            </td>
                          ))}
                          <td style={{ fontWeight: 600 }}>
                            {garmentSizes.reduce((s, sz) => s + (Number(garment.sizeGrid.full[sz]) || 0), 0)}
                          </td>
                        </tr>
                        <tr className="size-matrix__total-row">
                          <td className="size-matrix__row-label">Total</td>
                          {garmentSizes.map((sz) => (
                            <td key={sz}>{garment.perSize[sz] || ''}</td>
                          ))}
                          <td className="size-matrix__grand">{garment.grandTotal}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
                );
              })}

              {/* Optional Design Images Upload (up to 3) */}
              <div className="ui-field">
                <span className="ui-field__label">
                  Design Reference Images ({pendingImages.length}/3 · optional)
                </span>

                {pendingImages.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8 }}>
                    {pendingImages.map((img) => (
                      <div
                        key={img.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          padding: 10,
                          borderRadius: 12,
                          border: '1px solid var(--color-blue-border)',
                          backgroundColor: 'var(--color-blue-tint)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                          <img
                            src={img.previewUrl}
                            alt={img.name}
                            style={{
                              width: 52,
                              height: 52,
                              borderRadius: 10,
                              objectFit: 'cover',
                              border: '1px solid var(--color-border)',
                              background: '#fff',
                              flexShrink: 0,
                            }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-ink-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {img.name}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                              {submitting && uploadProgress > 0
                                ? `Uploading to Cloud Storage (${uploadProgress}%)...`
                                : 'Ready to upload on order save'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="ui-icon-btn"
                          onClick={() => removeSelectedImage(img.id)}
                          disabled={submitting}
                          aria-label={`Remove ${img.name}`}
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {pendingImages.length < 3 && (
                  <label
                    htmlFor="no-design-upload"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 10,
                      padding: '16px 14px',
                      borderRadius: 12,
                      border: '1.5px dashed var(--color-border-strong)',
                      backgroundColor: 'var(--color-bg-muted)',
                      color: 'var(--color-ink-secondary)',
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    <Upload size={16} color="var(--color-blue-primary)" />
                    <span>
                      Click to upload up to {3 - pendingImages.length} more{' '}
                      {3 - pendingImages.length === 1 ? 'image' : 'images'} (PNG, JPG, WebP · max 5 MB each)
                    </span>
                    <input
                      id="no-design-upload"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      className="sr-only"
                      onChange={handleDesignUpload}
                    />
                  </label>
                )}
              </div>
            </div>
          </Card>
        </div>

        {/* Right Sticky Order Summary */}
        <aside className="no-summary-card">
          <div className="os-header">
            <div>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--color-ink-primary)' }}>
                Order Summary
              </h2>
              <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', marginTop: 2 }}>
                Review order details before saving
              </div>
            </div>
            <Badge tone={grandTotal > 0 ? 'success' : 'blue'}>
              <CheckCircle2 size={12} />
              <span>{grandTotal > 0 ? 'Ready to Save' : 'Ready to Review'}</span>
            </Badge>
          </div>

          <div className="os-id-row">
            <div className="os-id-left">
              <span className="os-ord-num">{orderNumber || 'ORD-—'}</span>
              <span className="os-bill-sep" aria-hidden="true" />
              <span className="os-bill-text">
                Bill No.<strong>{billNo || '—'}</strong>
              </span>
            </div>
            <Badge
              tone={
                finalPriority === 'Urgent'
                  ? 'danger'
                  : finalPriority === 'High'
                  ? 'warning'
                  : 'blue'
              }
            >
              <Flag size={11} />
              <span>{finalPriority} Priority</span>
            </Badge>
          </div>

          <div className="os-section">
            <div className="os-section__title">
              <Users size={15} color="var(--color-ink-secondary)" />
              <span>Customer &amp; Product</span>
            </div>
            <div className="os-box os-cust-grid">
              <div className="os-cust-rows">
                <span>Party Name</span>
                <strong>{resolvedPartyName || 'Not entered'}</strong>
                <span>Products</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {garmentBreakdowns.map((g) => (
                    <Badge key={g.productType} tone="blue">
                      <ProductTypeIcon type={g.productType} size={12} />
                      <span>
                        {g.productType}
                        {g.grandTotal > 0 ? ` (${g.grandTotal})` : ''}
                      </span>
                    </Badge>
                  ))}
                </div>
                <span>Placed By</span>
                <strong>{orderPlacedBy || '—'}</strong>
              </div>
              <div className="os-product-tile" aria-hidden="true" style={{ overflow: 'hidden' }}>
                {pendingImages[0]?.previewUrl ? (
                  <img
                    src={pendingImages[0].previewUrl}
                    alt=""
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <ProductTypeIcon type={selectedTypes[0] || 'T-shirt'} size={26} />
                )}
              </div>
            </div>
          </div>

          <div className="os-section">
            <div className="os-section__title">
              <Layers size={15} color="var(--color-ink-secondary)" />
              <span>Production Assignments</span>
            </div>
            <div className="os-assign-grid">
              <div className="os-assign-card">
                <span className="os-assign-avatar" aria-hidden="true">
                  <User size={14} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {designer || '—'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--color-ink-muted)' }}>Designer</div>
                </div>
              </div>
              <div className="os-assign-card">
                <span className="os-assign-avatar" aria-hidden="true">
                  <User size={14} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {cuttingMaster || '—'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--color-ink-muted)' }}>Cutting Master</div>
                </div>
              </div>
            </div>
          </div>

          <div className="os-section">
            <div className="os-section__title">
              <Calendar size={15} color="var(--color-ink-secondary)" />
              <span>Important Dates</span>
            </div>
            <div className="os-dates-grid">
              <div className="os-date-card">
                <span className="os-date-card__label">Party Booking</span>
                <span className="os-date-card__val">{partyBookingDate || '—'}</span>
              </div>
              <div className="os-date-card">
                <span className="os-date-card__label">Factory Booking</span>
                <span className="os-date-card__val">{factoryBookingDate || '—'}</span>
              </div>
              <div className="os-date-card os-date-card--highlight">
                <span className="os-date-card__label">
                  <Truck size={11} color="var(--color-blue-primary)" /> Delivery Date
                </span>
                <span className="os-date-card__val">{dueDate || 'No date'}</span>
              </div>
            </div>
          </div>

          <div className="os-section">
            <div className="os-section__title">
              <Box size={15} color="var(--color-ink-secondary)" />
              <span>Order Quantity</span>
            </div>
            <div className={`os-qty-box ${grandTotal === 0 ? 'os-qty-box--empty' : ''}`}>
              <div className="os-qty-box__top">
                <span>Total Quantity</span>
                <span className="os-qty-box__num">{grandTotal.toLocaleString()}</span>
              </div>
              <div className="os-qty-box__sub">
                {grandTotal === 0 ? (
                  <>
                    <AlertCircle size={13} />
                    <span>No quantities added yet. Complete the size sheet before saving.</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={13} color="var(--color-blue-primary)" />
                    <span>Moves together as 1 order through {stages.length} stages.</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {dailyLimit !== null && (
            <div
              className={`os-qty-box ${exceedsDailyLimit ? 'os-qty-box--limit-exceeded' : ''}`}
              style={{
                borderColor: exceedsDailyLimit ? '#fca5a5' : undefined,
                background: exceedsDailyLimit ? '#fef2f2' : undefined,
              }}
            >
              <div className="os-qty-box__top" style={{ fontSize: 12.5 }}>
                <span>Daily Order Limit ({factoryBookingDate})</span>
                <span
                  style={{
                    fontWeight: 800,
                    color: exceedsDailyLimit ? '#b91c1c' : 'var(--color-ink-primary)',
                  }}
                >
                  {bookedPiecesForDate + grandTotal} / {dailyLimit} pcs
                </span>
              </div>
              <div
                style={{
                  height: 6,
                  borderRadius: 9999,
                  background: '#e2e8f0',
                  overflow: 'hidden',
                  margin: '8px 0',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, Math.round(((bookedPiecesForDate + grandTotal) / dailyLimit) * 100))}%`,
                    background: exceedsDailyLimit
                      ? '#dc2626'
                      : remainingPieces <= Math.max(20, dailyLimit * 0.1)
                      ? '#d97706'
                      : 'var(--color-blue-primary)',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
              <div className="os-qty-box__sub" style={{ color: exceedsDailyLimit ? '#b91c1c' : undefined }}>
                {exceedsDailyLimit ? (
                  <>
                    <AlertCircle size={13} style={{ flexShrink: 0 }} />
                    <span>
                      Exceeds daily limit by {(bookedPiecesForDate + grandTotal - dailyLimit).toLocaleString()} pcs (only{' '}
                      {remainingPieces} pcs left today). Update limit in Admin Settings.
                    </span>
                  </>
                ) : (
                  <span>
                    {bookedPiecesForDate} booked today · <strong>{remainingPieces} pcs</strong> remaining before this order.
                  </span>
                )}
              </div>
            </div>
          )}

          <Button
            type="submit"
            variant={grandTotal > 0 && !exceedsDailyLimit ? 'primary' : 'secondary'}
            size="lg"
            fullWidth
            loading={submitting}
            disabled={submitting || exceedsDailyLimit}
            style={{ borderRadius: '12px' }}
          >
            <Save size={16} />
            <span>{submitting ? 'Saving Order...' : 'Save order'}</span>
          </Button>
        </aside>
      </form>
    </div>
  );
}
