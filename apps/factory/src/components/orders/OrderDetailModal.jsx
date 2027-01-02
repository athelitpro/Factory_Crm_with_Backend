import React, { useState, useEffect, useRef } from 'react';
import {
  Check,
  AlertTriangle,
  AlertCircle,
  CircleDot,
  Upload,
  X,
  Pencil,
  Plus,
  Scissors,
  Play,
  Pause,
  CheckCircle2,
  ArrowLeftRight,
  FileText,
  Printer,
  RotateCcw,
  Users,
  Trash2,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { AssignCuttingTableModal, getTableStatusTone } from '../cutting/AssignCuttingTableModal';
import { OrderSheetPreview } from './OrderSheetPreview';
import { EventOrderSheetPreview } from './EventOrderSheetPreview';
import {
  GARMENT_SIZES,
  CUTTING_PROGRESS_STATUSES,
  CUTTING_TABLE_STATUSES,
  STAGE_STATUS_LABELS,
  computeSizeTotals,
  normalizeIndianPhoneDigits,
} from '../../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../../shared/firebase';
import {
  isCuttingStage,
  hasClientPermission,
  canClientApproveStage,
  formatDateTime,
  safeMediaUrl,
  validateMediaFile,
} from '../../services/crmRepository';
import {
  deleteStorageObjectBestEffort,
  uploadOrderDocument,
  uploadOrderImage,
} from '../../services/firebaseRepository';

function sanitizeImageEntries(images = []) {
  return images
    .filter((img) => img && img.storagePath && img.url)
    .map((img) => ({
      imageId: img.imageId,
      label: img.label || img.imageId,
      mimeType: img.mimeType || 'image/png',
      storagePath: img.storagePath,
      url: img.url,
      uploadedAt: img.uploadedAt || new Date().toISOString(),
    }));
}

function sanitizeDocumentEntries(docs = []) {
  return docs
    .filter((d) => d && typeof d === 'object' && d.storagePath && (d.url || d.dataUrl))
    .map((d) => ({
      documentId: d.documentId,
      fileName: d.fileName,
      fileSize: Number(d.fileSize) || 0,
      mimeType: d.mimeType || 'application/pdf',
      storagePath: d.storagePath,
      url: d.url || d.dataUrl,
      uploadedAt: d.uploadedAt || new Date().toISOString(),
    }));
}

export function OrderDetailModal({
  order,
  stages,
  staffList,
  garmentSizes = GARMENT_SIZES,
  cuttingTables = [],
  orders = [],
  userRole,
  permissions = [],
  approvalScopeMode = 'all',
  approvedStageIds = [],
  onClose,
  onUpdateOrder,
  onMoveOrderStage,
  onDeleteOrder,
  onAssignCuttingTable,
  onReassignCuttingTable,
  onStartCutting,
  onPauseCutting,
  onResumeCutting,
  onCompleteCutting,
  onMarkDispatched,
}) {
  const [stageId, setStageId] = useState(order?.stageId || '');
  const [assignedStaffId, setAssignedStaffId] = useState(order?.assignedStaffId || '');
  const [internalNotes, setInternalNotes] = useState(order?.internalNotes || '');
  const [customerNote, setCustomerNote] = useState(order?.customerNote || '');
  const [attentionFlag, setAttentionFlag] = useState(Boolean(order?.attentionFlag));
  const [attentionReason, setAttentionReason] = useState(order?.attentionReason || '');
  const [designImage, setDesignImage] = useState(order?.designImage || '');
  const [designImageName, setDesignImageName] = useState(order?.designImageName || '');
  const [orderImages, setOrderImages] = useState(() => order?.images || []);
  const [orderDocuments, setOrderDocuments] = useState(() => order?.documents || []);
  const [sizeGrid, setSizeGrid] = useState(() => order?.sizeGrid || { half: {}, full: {} });
  const [editingQty, setEditingQty] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [billNo, setBillNo] = useState(order?.billNo || '');
  const [title, setTitle] = useState(order?.title || '');
  const [orderPlacedBy, setOrderPlacedBy] = useState(order?.orderPlacedBy || '');
  const [customerPhone, setCustomerPhone] = useState(order?.customerPhone || '');
  const [designer, setDesigner] = useState(order?.designer || '');
  const [cuttingMaster, setCuttingMaster] = useState(order?.cuttingMaster || '');
  const [partyBookingDate, setPartyBookingDate] = useState(order?.partyBookingDate || '');
  const [factoryBookingDate, setFactoryBookingDate] = useState(order?.factoryBookingDate || '');
  const [dueDate, setDueDate] = useState(order?.dueDate || '');
  const [markUrgent, setMarkUrgent] = useState(order?.priority === 'Urgent');
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('details'); // 'details' | 'sheet'
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [redoModalOpen, setRedoModalOpen] = useState(false);
  const [redoTargetStageId, setRedoTargetStageId] = useState('');
  const [redoReason, setRedoReason] = useState('');
  const [redoError, setRedoError] = useState('');
  const prevOrderIdRef = useRef(order?.id || null);

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    if (!order) {
      prevOrderIdRef.current = null;
      return;
    }
    const orderChanged = prevOrderIdRef.current !== order.id;
    prevOrderIdRef.current = order.id;
    if (!orderChanged) return;

    setStageId(order.stageId);
    setAssignedStaffId(order.assignedStaffId || '');
    setInternalNotes(order.internalNotes || '');
    setCustomerNote(order.customerNote || '');
    setAttentionFlag(Boolean(order.attentionFlag));
    setAttentionReason(order.attentionReason || '');
    setDesignImage(order.designImage || '');
    setDesignImageName(order.designImageName || '');
    setOrderImages(Array.isArray(order.images) ? order.images : []);
    setOrderDocuments(Array.isArray(order.documents) ? order.documents : []);
    setSizeGrid(order.sizeGrid || { half: {}, full: {} });
    setEditingQty(false);
    setEditingDetails(false);
    setBillNo(order.billNo || '');
    setTitle(order.title || '');
    setOrderPlacedBy(order.orderPlacedBy || '');
    setCustomerPhone(order.customerPhone || '');
    setDesigner(order.designer || '');
    setCuttingMaster(order.cuttingMaster || '');
    setPartyBookingDate(order.partyBookingDate || '');
    setFactoryBookingDate(order.factoryBookingDate || '');
    setDueDate(order.dueDate || '');
    setMarkUrgent(order.priority === 'Urgent');
    setActiveTab('details');
    setDeleteConfirmOpen(false);
    setRedoModalOpen(false);
    setRedoTargetStageId('');
    setRedoReason('');
    setRedoError('');
    setModalError('');
    setUploadProgressText('');
  }, [order]);

  if (!order) return null;

  const effectiveStages =
    Array.isArray(order.workflowStagesSnapshot) && order.workflowStagesSnapshot.length > 0
      ? order.workflowStagesSnapshot
      : stages;
  const currentIdx = Math.max(
    0,
    effectiveStages.findIndex((s) => s.id === stageId)
  );
  const currentStage = effectiveStages[currentIdx];
  const prevStage = currentIdx > 0 ? effectiveStages[currentIdx - 1] : null;
  const nextStage = effectiveStages[currentIdx + 1];
  const currentStageStatus = order.currentStageStatus || 'pending';
  const currentStageStatusLabel = STAGE_STATUS_LABELS[currentStageStatus] || 'Pending';
  const assignedStaff = staffList.find((s) => s.id === assignedStaffId);
  const isAdmin = userRole === 'admin';
  const isEventOrder = order.orderKind === 'event';
  const eventTeamCount = Number(order.teamCount) || (Array.isArray(order.teams) ? order.teams.length : 0);
  const canEditOrder = hasClientPermission(userRole, permissions, 'orders.edit');
  const canUploadImages =
    canEditOrder || hasClientPermission(userRole, permissions, 'orders.media_upload');
  const canEditBookingMeta =
    isAdmin ||
    hasClientPermission(userRole, permissions, 'orders.edit_booking') ||
    hasClientPermission(userRole, permissions, 'production.override');
  const canAdvanceStage = hasClientPermission(userRole, permissions, 'production.advance');
  const canReverseStage = hasClientPermission(userRole, permissions, 'production.reverse');
  const canReverseAnyStage =
    isAdmin || hasClientPermission(userRole, permissions, 'production.reverse_any');
  const canSkipStagePerm =
    isAdmin ||
    hasClientPermission(userRole, permissions, 'production.skip_stages') ||
    hasClientPermission(userRole, permissions, 'production.override');
  const canStageStatusPerm =
    hasClientPermission(userRole, permissions, 'production.stage_status') || canAdvanceStage;
  const canApproveCurrentStage = canClientApproveStage(
    userRole,
    approvalScopeMode,
    approvedStageIds,
    currentStage?.id
  );
  const reversibleStages =
    isAdmin || (canReverseStage && canReverseAnyStage)
      ? effectiveStages.filter((_, idx) => idx < currentIdx)
      : canReverseStage && canApproveCurrentStage
      ? effectiveStages.filter(
          (s, idx) =>
            idx < currentIdx &&
            canClientApproveStage(userRole, approvalScopeMode, approvedStageIds, s.id)
        )
      : [];
  const canMoveForwardHere = canAdvanceStage && canApproveCurrentStage;
  const canMoveBackHere = Boolean(reversibleStages.length > 0 && onMoveOrderStage);
  const canChangeStatusHere = canStageStatusPerm && canApproveCurrentStage;
  const canDispatch =
    hasClientPermission(userRole, permissions, 'dispatch.complete') && canApproveCurrentStage;
  const canAssignCutting =
    hasClientPermission(userRole, permissions, 'cutting.assign') && canApproveCurrentStage;
  const canStartCutting =
    hasClientPermission(userRole, permissions, 'cutting.start') && canApproveCurrentStage;
  const canPauseCutting =
    hasClientPermission(userRole, permissions, 'cutting.pause') && canApproveCurrentStage;
  const canResumeCutting =
    hasClientPermission(userRole, permissions, 'cutting.resume') && canApproveCurrentStage;
  const canCompleteCutting =
    hasClientPermission(userRole, permissions, 'cutting.complete') && canApproveCurrentStage;
  const canEditDetailsSection = canEditOrder || canEditBookingMeta;
  const canSaveModal = canEditOrder || canUploadImages || canEditBookingMeta;
  const jumpableStages =
    canSkipStagePerm && canApproveCurrentStage
      ? effectiveStages.filter((s, idx) => {
          if (s.id === currentStage?.id) return false;
          if (isAdmin) return true;
          if (idx < currentIdx) {
            return (
              canReverseStage &&
              (canReverseAnyStage ||
                canClientApproveStage(userRole, approvalScopeMode, approvedStageIds, s.id))
            );
          }
          return true;
        })
      : [];
  const inCuttingStage = isCuttingStage(currentStage);
  const assignedTable = order.cuttingTableId
    ? cuttingTables.find((t) => t.id === order.cuttingTableId)
    : null;
  const cuttingStatus = order.cuttingStatus || CUTTING_PROGRESS_STATUSES.PENDING;
  const isCuttingPaused =
    cuttingStatus === CUTTING_PROGRESS_STATUSES.PAUSED ||
    assignedTable?.status === CUTTING_TABLE_STATUSES.PAUSED;
  const isCuttingInProgress = cuttingStatus === CUTTING_PROGRESS_STATUSES.IN_PROGRESS;
  const isBusy = saving || uploadingMedia;

  const initials = (order.customerName || 'C')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleDesignUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const currentCount = orderImages.length;
    const remainingSlots = 3 - currentCount;
    if (remainingSlots <= 0) {
      setModalError('Maximum 3 design images allowed per order.');
      return;
    }

    const chosen = files.slice(0, remainingSlots);
    setModalError(
      files.length > remainingSlots
        ? 'Maximum 3 design images allowed per order. Extra files were skipped.'
        : ''
    );
    setUploadingMedia(true);
    try {
      const uploaded = [];
      for (let i = 0; i < chosen.length; i += 1) {
        const file = chosen[i];
        const validationErr = validateMediaFile(file, 'image');
        if (validationErr) {
          throw new Error(validationErr);
        }
        setUploadProgressText(`Uploading image ${i + 1}/${chosen.length}...`);
        const meta = await uploadOrderImage(order.id, file, (pct) => {
          setUploadProgressText(`Uploading "${file.name}" (${pct}%)...`);
        });
        uploaded.push(meta);
      }

      setOrderImages((prev) => {
        const next = [...prev, ...uploaded].slice(0, 3);
        if (!designImage && next[0]?.url) {
          setDesignImage(next[0].url);
          setDesignImageName(next[0].label);
        }
        return next;
      });
    } catch (err) {
      setModalError(extractFirebaseErrorMessage(err, 'Failed to upload image.'));
    } finally {
      setUploadingMedia(false);
      setUploadProgressText('');
    }
  };

  const handleRemoveImage = (img) => {
    const storagePath = img?.storagePath;
    if (storagePath && !(order.images || []).some((oImg) => oImg.storagePath === storagePath)) {
      deleteStorageObjectBestEffort(storagePath);
    }
    setOrderImages((prev) => {
      const next = prev.filter((item) => item.imageId !== img.imageId);
      setDesignImage(next[0]?.url || '');
      setDesignImageName(next[0]?.label || '');
      return next;
    });
  };

  const handlePdfUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setModalError('');
    setUploadingMedia(true);
    try {
      const uploadedDocs = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const validationErr = validateMediaFile(file, 'pdf');
        if (validationErr) {
          throw new Error(validationErr);
        }
        setUploadProgressText(`Uploading PDF ${i + 1}/${files.length}...`);
        const docMeta = await uploadOrderDocument(order.id, file, (pct) => {
          setUploadProgressText(`Uploading "${file.name}" (${pct}%)...`);
        });
        uploadedDocs.push(docMeta);
      }
      setOrderDocuments((prev) => [...prev, ...uploadedDocs]);
    } catch (err) {
      setModalError(extractFirebaseErrorMessage(err, 'Failed to upload PDF document.'));
    } finally {
      setUploadingMedia(false);
      setUploadProgressText('');
    }
  };

  const handleRemoveDocument = (docItem) => {
    const storagePath = docItem?.storagePath;
    if (storagePath && !(order.documents || []).some((oDoc) => oDoc.storagePath === storagePath)) {
      deleteStorageObjectBestEffort(storagePath);
    }
    setOrderDocuments((prev) => prev.filter((d) => d.documentId !== docItem.documentId));
  };

  const { perSize, grandTotal } = computeSizeTotals(sizeGrid, garmentSizes);
  const resolvedTotalQty = grandTotal > 0 ? grandTotal : order.totalQty;

  const updateSizeCell = (sleeve, size, value) => {
    const num = Math.max(0, parseInt(value, 10) || 0);
    setSizeGrid((prev) => ({
      ...prev,
      [sleeve]: {
        ...(prev[sleeve] || {}),
        [size]: num,
      },
    }));
  };

  const buildSanitizedMediaChanges = () => {
    const cleanNextImages = sanitizeImageEntries(orderImages);
    const cleanPrevImages = sanitizeImageEntries(order.images || []);
    const imagesChanged =
      JSON.stringify(cleanNextImages) !== JSON.stringify(cleanPrevImages);

    const cleanNextDocs = sanitizeDocumentEntries(orderDocuments);
    const cleanPrevDocs = sanitizeDocumentEntries(order.documents || []);
    const docsChanged =
      JSON.stringify(cleanNextDocs) !== JSON.stringify(cleanPrevDocs);

    return {
      cleanNextImages,
      imagesChanged,
      cleanNextDocs,
      docsChanged,
    };
  };

  const normalizedBillInput = billNo.trim().toUpperCase();
  const duplicateBillError =
    normalizedBillInput &&
    orders.some(
      (o) =>
        o.id !== order.id &&
        String(o.billNo || '').trim().toUpperCase() === normalizedBillInput
    )
      ? `Bill no ${normalizedBillInput} already exists.`
      : '';

  const handleSave = async () => {
    if (isBusy) return;

    // If caller lacks full orders.edit, build a strictly scoped patch containing only allowed field groups
    if (!canEditOrder) {
      setModalError('');
      const scopedPatch = {};
      if (canEditBookingMeta) {
        if (!title.trim()) {
          setModalError('Order title cannot be empty.');
          return;
        }
        if (!dueDate) {
          setModalError('Delivery date is required.');
          return;
        }
        if (
          customerPhone.trim() &&
          normalizeIndianPhoneDigits(customerPhone).length !== 10
        ) {
          setModalError('Enter a valid 10-digit party mobile number.');
          return;
        }
        if (title.trim() !== String(order.title || '').trim()) scopedPatch.title = title.trim();
        if (orderPlacedBy.trim() !== String(order.orderPlacedBy || '').trim())
          scopedPatch.orderPlacedBy = orderPlacedBy.trim();
        if (customerPhone.trim() !== String(order.customerPhone || '').trim())
          scopedPatch.customerPhone = customerPhone.trim();
        if (designer.trim() !== String(order.designer || '').trim())
          scopedPatch.designer = designer.trim();
        if (cuttingMaster.trim() !== String(order.cuttingMaster || '').trim())
          scopedPatch.cuttingMaster = cuttingMaster.trim();
        if (partyBookingDate && partyBookingDate !== (order.partyBookingDate || ''))
          scopedPatch.partyBookingDate = partyBookingDate;
        if (factoryBookingDate && factoryBookingDate !== (order.factoryBookingDate || ''))
          scopedPatch.factoryBookingDate = factoryBookingDate;
        if (dueDate && dueDate !== (order.dueDate || '')) scopedPatch.dueDate = dueDate;
        if (markUrgent !== (order.priority === 'Urgent')) scopedPatch.markUrgent = markUrgent;
      }

      setSaving(true);
      try {
        if (canUploadImages) {
          const { cleanNextImages, imagesChanged } = buildSanitizedMediaChanges();
          if (imagesChanged) {
            scopedPatch.images = cleanNextImages;
            scopedPatch.designImage = cleanNextImages[0]?.url || null;
            scopedPatch.designImageName = cleanNextImages[0]?.label || null;
          }
        }
        if (Object.keys(scopedPatch).length === 0) {
          onClose();
          return;
        }
        await onUpdateOrder(order.id, scopedPatch);
        onClose();
      } catch (err) {
        setModalError(extractFirebaseErrorMessage(err, 'Unable to save allowed order updates.'));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (grandTotal <= 0) {
      setModalError('Order quantity must be greater than 0 pieces.');
      return;
    }

    const cleanBillNo = billNo.trim().toUpperCase();
    if (cleanBillNo && (!/^[A-Z0-9-]+$/.test(cleanBillNo) || cleanBillNo.length > 32)) {
      setModalError('Bill no may only contain letters, numbers, and hyphens (max 32 characters).');
      return;
    }
    if (duplicateBillError) {
      setModalError(duplicateBillError);
      return;
    }
    if (canEditBookingMeta && !title.trim()) {
      setModalError('Order title cannot be empty.');
      return;
    }
    if (canEditBookingMeta && !dueDate) {
      setModalError('Delivery date is required.');
      return;
    }
    if (
      canEditBookingMeta &&
      customerPhone.trim() &&
      normalizeIndianPhoneDigits(customerPhone).length !== 10
    ) {
      setModalError('Enter a valid 10-digit party mobile number.');
      return;
    }

    setModalError('');
    setSaving(true);
    try {
      const { cleanNextImages, imagesChanged, cleanNextDocs, docsChanged } =
        buildSanitizedMediaChanges();

      const patch = {
        internalNotes,
        customerNote,
        attentionFlag,
        attentionReason: attentionFlag ? attentionReason : '',
        sizeGrid,
      };
      if (stageId !== order.stageId) {
        patch.stageId = stageId;
      }

      if (cleanBillNo !== String(order.billNo || '').trim().toUpperCase()) {
        patch.billNo = cleanBillNo;
      }

      if (canEditBookingMeta) {
        if (title.trim() !== String(order.title || '').trim()) {
          patch.title = title.trim();
        }
        if (orderPlacedBy.trim() !== String(order.orderPlacedBy || '').trim()) {
          patch.orderPlacedBy = orderPlacedBy.trim();
        }
        if (customerPhone.trim() !== String(order.customerPhone || '').trim()) {
          patch.customerPhone = customerPhone.trim();
        }
        if (designer.trim() !== String(order.designer || '').trim()) {
          patch.designer = designer.trim();
        }
        if (cuttingMaster.trim() !== String(order.cuttingMaster || '').trim()) {
          patch.cuttingMaster = cuttingMaster.trim();
        }
        if (partyBookingDate && partyBookingDate !== (order.partyBookingDate || '')) {
          patch.partyBookingDate = partyBookingDate;
        }
        if (factoryBookingDate && factoryBookingDate !== (order.factoryBookingDate || '')) {
          patch.factoryBookingDate = factoryBookingDate;
        }
        if (dueDate && dueDate !== (order.dueDate || '')) {
          patch.dueDate = dueDate;
        }
        if (markUrgent !== (order.priority === 'Urgent')) {
          patch.markUrgent = markUrgent;
        }
      }

      if (isAdmin && assignedStaffId !== (order.assignedStaffId || '')) {
        patch.assignedStaffId = assignedStaffId;
      }

      if (imagesChanged) {
        patch.images = cleanNextImages;
        patch.designImage = cleanNextImages[0]?.url || null;
        patch.designImageName = cleanNextImages[0]?.label || null;
      }

      if (docsChanged) {
        patch.documents = cleanNextDocs;
      }

      await onUpdateOrder(order.id, patch);
      onClose();
    } catch (err) {
      setModalError(extractFirebaseErrorMessage(err, 'Unable to save order changes.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (isBusy) return;
    setModalError('');
    setSaving(true);
    try {
      await onDeleteOrder(order.id);
      setDeleteConfirmOpen(false);
      onClose();
    } catch (err) {
      setDeleteConfirmOpen(false);
      setModalError(extractFirebaseErrorMessage(err, 'Unable to delete order.'));
    } finally {
      setSaving(false);
    }
  };

  const openRedoModal = (suggestedStageId = '') => {
    if (!canMoveBackHere) return;
    const defaultId =
      suggestedStageId && reversibleStages.some((s) => s.id === suggestedStageId)
        ? suggestedStageId
        : reversibleStages[reversibleStages.length - 1]?.id || '';
    setRedoTargetStageId(defaultId);
    setRedoReason('');
    setRedoError('');
    setRedoModalOpen(true);
  };

  const handleConfirmRedo = async () => {
    if (isBusy || !onMoveOrderStage) return;
    if (!redoTargetStageId) {
      setRedoError('Select a stage to move back to.');
      return;
    }
    const cleanReason = redoReason.trim();
    if (cleanReason.length < 3) {
      setRedoError('Please enter a short reason for redoing/moving back this order.');
      return;
    }
    setRedoError('');
    setModalError('');
    setSaving(true);
    try {
      await onMoveOrderStage(order.id, redoTargetStageId, undefined, {
        overrideReason: cleanReason,
      });
      setStageId(redoTargetStageId);
      setRedoModalOpen(false);
      setRedoReason('');
    } catch (err) {
      setRedoError(extractFirebaseErrorMessage(err, 'Unable to redo/move order stage backward.'));
    } finally {
      setSaving(false);
    }
  };

  const handleApproveAndMove = async () => {
    if (isBusy || !nextStage) return;
    setModalError('');
    setSaving(true);
    try {
      if (inCuttingStage && assignedTable && onCompleteCutting) {
        await onCompleteCutting(order.id);
        setStageId(nextStage.id);
      } else if (onMoveOrderStage) {
        await onMoveOrderStage(order.id, nextStage.id);
        setStageId(nextStage.id);
      } else {
        await onUpdateOrder?.(order.id, { stageId: nextStage.id });
        setStageId(nextStage.id);
      }
    } catch (err) {
      setModalError(extractFirebaseErrorMessage(err, 'Unable to advance order stage.'));
    } finally {
      setSaving(false);
    }
  };

  const handleStageStatusChange = async (targetStageStatus) => {
    if (isBusy || !onMoveOrderStage) return;
    setModalError('');
    setSaving(true);
    try {
      await onMoveOrderStage(order.id, order.stageId, undefined, { targetStageStatus });
    } catch (err) {
      setModalError(extractFirebaseErrorMessage(err, 'Unable to update stage status.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDispatch = async () => {
    if (isBusy || !onMarkDispatched) return;
    setModalError('');
    setSaving(true);
    try {
      const { cleanNextImages, imagesChanged, cleanNextDocs, docsChanged } =
        buildSanitizedMediaChanges();

      const pendingMedia =
        imagesChanged || docsChanged
          ? {
              ...(imagesChanged
                ? {
                    images: cleanNextImages,
                    designImage: cleanNextImages[0]?.url || null,
                    designImageName: cleanNextImages[0]?.label || null,
                  }
                : {}),
              ...(docsChanged ? { documents: cleanNextDocs } : {}),
            }
          : undefined;

      await onMarkDispatched(order.id, pendingMedia);
      onClose?.();
    } catch (err) {
      setModalError(extractFirebaseErrorMessage(err, 'Unable to mark order as dispatched.'));
    } finally {
      setSaving(false);
    }
  };

  const runCuttingAction = async (fn) => {
    if (isBusy || !fn) return;
    setModalError('');
    setSaving(true);
    try {
      await fn(order.id);
    } catch (err) {
      setModalError(extractFirebaseErrorMessage(err, 'Cutting operation failed.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(order)}
        onClose={isBusy ? undefined : onClose}
        title={`${order.customerName} — Order No. ${order.id}`}
        size="lg"
        variant="drawer"
        footer={
          <>
            {isAdmin && (
              <Button
                variant="danger"
                onClick={() => setDeleteConfirmOpen(true)}
                disabled={isBusy}
                style={{ marginRight: 'auto' }}
              >
                <Trash2 size={14} />
                <span>Delete Order</span>
              </Button>
            )}
            <Button variant="secondary" onClick={onClose} disabled={isBusy}>
              Cancel
            </Button>
            {canSaveModal && (
              <Button
                variant="primary"
                onClick={handleSave}
                loading={saving}
                disabled={isBusy}
              >
                Save Progress
              </Button>
            )}
          </>
        }
      >
        <div className="crm-stack" style={{ gap: 16 }}>
          {modalError && (
            <div className="ui-alert ui-alert--error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{modalError}</span>
            </div>
          )}

          {uploadProgressText && (
            <div className="ui-alert ui-alert--info">
              <span>{uploadProgressText}</span>
            </div>
          )}

          {/* Hero Header */}
          <div className="od-hero">
            <div className="od-hero__left">
              <div className="od-thumb" aria-hidden="true" style={{ overflow: 'hidden' }}>
                {designImage ? (
                  <img
                    src={designImage}
                    alt=""
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  initials
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  <Badge tone="blue">{currentStage?.name || 'In Progress'}</Badge>
                  {isEventOrder && (
                    <Badge tone="blue">
                      <Users size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                      Event · {eventTeamCount} {eventTeamCount === 1 ? 'Team' : 'Teams'}
                    </Badge>
                  )}
                  <Badge
                    tone={
                      order.priority === 'Urgent'
                        ? 'danger'
                        : order.priority === 'High'
                        ? 'warning'
                        : 'neutral'
                    }
                  >
                    {order.priority} Priority
                  </Badge>
                  <Badge tone="neutral">Due {order.dueDate}</Badge>
                </div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: 'var(--color-ink-primary)' }}>
                  {order.customerName}
                </h2>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--color-ink-secondary)', marginTop: 2 }}>
                  Order No. {order.id}
                  {order.billNo ? ` · Bill ${order.billNo}` : ''} · {order.title}
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', marginTop: 2 }}>
                  Entered {order.createdAt}
                </div>
              </div>
            </div>
          </div>

          {/* Details / Printable Order Sheet Tabs */}
          <div className="ord-pill-tabs" role="tablist" aria-label="Order view mode" style={{ alignSelf: 'flex-start' }}>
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
            isEventOrder ? (
              <EventOrderSheetPreview
                order={order}
                garmentSizes={garmentSizes}
                canEdit={canEditOrder}
                canUploadPhotos={canUploadImages}
                onUpdateOrder={onUpdateOrder}
              />
            ) : (
              <OrderSheetPreview
                order={order}
                canEdit={canEditOrder}
                onUpdateOrder={onUpdateOrder}
              />
            )
          ) : (
            <>
          {/* Next step callout */}
          <div
            className="od-next-banner"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            {inCuttingStage && !assignedTable ? (
              <>
                <span>
                  <strong>Next step:</strong> assign a cutting table. Cutting cannot start until a table is assigned.
                </span>
                {onAssignCuttingTable && canAssignCutting && (
                  <Button variant="primary" size="sm" onClick={() => setTableModalOpen(true)} disabled={isBusy}>
                    <Scissors size={13} />
                    <span>Assign Table</span>
                  </Button>
                )}
              </>
            ) : nextStage ? (
              <>
                <span>
                  <strong>Current:</strong> {currentStage?.name} · <strong>Next step:</strong> move to{' '}
                  {nextStage.name}.
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {canMoveBackHere && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openRedoModal(prevStage?.id)}
                      disabled={isBusy}
                    >
                      <RotateCcw size={13} />
                      <span>Redo / Move Back</span>
                    </Button>
                  )}
                  {((inCuttingStage && assignedTable && onCompleteCutting) ? canCompleteCutting : canMoveForwardHere) && (
                    <Button
                      variant="success"
                      size="sm"
                      onClick={handleApproveAndMove}
                      disabled={isBusy}
                    >
                      <Check size={14} />
                      <span>Approve &amp; Move to {nextStage.name}</span>
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <>
                <span>
                  <strong>Final stage reached:</strong> {currentStage?.name}. Ready for dispatch.
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {canMoveBackHere && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openRedoModal(prevStage?.id)}
                      disabled={isBusy}
                    >
                      <RotateCcw size={13} />
                      <span>Redo / Move Back</span>
                    </Button>
                  )}
                  {!order.dispatchedAt && onMarkDispatched && canDispatch && (
                    <Button
                      variant="success"
                      size="sm"
                      onClick={handleDispatch}
                      disabled={isBusy}
                    >
                      <Check size={14} />
                      <span>Mark as Dispatched</span>
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>

          {!isAdmin && !canApproveCurrentStage && (
            <div className="od-readonly-stage" role="status">
              <span>
                Read-only stage — you can view all order details, but only staff authorized for{' '}
                <strong>{currentStage?.name || 'this stage'}</strong> (or Admin) can approve or move this step.
              </span>
            </div>
          )}

          {/* Circular Stage Timeline Card */}
          <div className="od-timeline-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--color-ink-secondary)' }}>
                  Stage Status:
                </span>
                <Badge tone={currentStageStatus === 'completed' ? 'success' : currentStageStatus === 'in_progress' ? 'blue' : 'warning'}>
                  {currentStageStatusLabel}
                </Badge>
                {order.workflowVersion && (
                  <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                    Workflow v{order.workflowVersion}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {jumpableStages.length > 0 && onMoveOrderStage && (
                  <select
                    className="ui-input ui-input--sm ui-select"
                    style={{ width: 'auto', minWidth: 165, height: 30, fontSize: 12 }}
                    aria-label="Jump to production stage"
                    disabled={isBusy}
                    value=""
                    onChange={async (e) => {
                      const targetId = e.target.value;
                      if (!targetId) return;
                      const targetIdx = effectiveStages.findIndex((s) => s.id === targetId);
                      if (targetIdx >= 0 && targetIdx < currentIdx) {
                        openRedoModal(targetId);
                        return;
                      }
                      setModalError('');
                      setSaving(true);
                      try {
                        await onMoveOrderStage(order.id, targetId);
                        setStageId(targetId);
                      } catch (err) {
                        setModalError(
                          extractFirebaseErrorMessage(err, 'Unable to move order to selected stage.')
                        );
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    <option value="">Jump to stage...</option>
                    {jumpableStages.map((stg) => (
                      <option key={stg.id} value={stg.id}>
                        {stg.name}
                      </option>
                    ))}
                  </select>
                )}
                {currentStageStatus === 'pending' && onMoveOrderStage && canChangeStatusHere && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => handleStageStatusChange('in_progress')}
                  >
                    Mark In Progress
                  </Button>
                )}
                {currentStageStatus !== 'completed' && onMoveOrderStage && canChangeStatusHere && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => handleStageStatusChange('completed')}
                  >
                    Mark Completed
                  </Button>
                )}
              </div>
            </div>
            <div className="od-timeline" role="group" aria-label="Production workflow stages">
              {effectiveStages.map((s, idx) => {
                const isDone = idx < currentIdx;
                const isCurrent = idx === currentIdx;
                const historyEntry = Array.isArray(order.stageHistory)
                  ? [...order.stageHistory].reverse().find((h) => h.stageId === s.id)
                  : null;
                return (
                  <div
                    key={s.id}
                    className={`od-step ${
                      isDone ? 'od-step--done' : isCurrent ? 'od-step--current' : ''
                    }`}
                  >
                    <span className="od-step__circle">
                      {isDone ? (
                        <Check size={15} />
                      ) : isCurrent ? (
                        <CircleDot size={15} />
                      ) : (
                        <span>{idx + 1}</span>
                      )}
                    </span>
                    <span className="od-step__name">{s.name}</span>
                    <span className="od-step__status">
                      {isDone ? 'Completed' : isCurrent ? currentStageStatusLabel : 'Waiting'}
                    </span>
                    {isDone && historyEntry?.approvedByName && (
                      <span
                        className="od-step__by"
                        title={`Approved by ${historyEntry.approvedByName}${
                          historyEntry.completedAt ? ` · ${formatDateTime(historyEntry.completedAt)}` : ''
                        }`}
                      >
                        By {historyEntry.approvedByName}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cutting Table Allocation Panel */}
          {(inCuttingStage || assignedTable) && (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-blue-border)',
                backgroundColor: 'var(--color-blue-tint)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Scissors size={16} color="var(--color-blue-primary)" />
                  <strong style={{ fontSize: 14, color: 'var(--color-ink-primary)' }}>
                    Cutting Table Allocation
                  </strong>
                </div>
                {assignedTable ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Badge tone={getTableStatusTone(assignedTable.status, assignedTable.isActive)}>
                      {assignedTable.name} · {assignedTable.status}
                    </Badge>
                    <Badge tone="neutral">{cuttingStatus}</Badge>
                  </div>
                ) : (
                  <Badge tone="warning">Unassigned · In Collection Line</Badge>
                )}
              </div>

              {assignedTable ? (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12.5, color: 'var(--color-ink-secondary)' }}>
                    <span>
                      Assigned: <strong>{formatDateTime(assignedTable.assignedAt || order.cuttingAssignedAt)}</strong>
                    </span>
                    {(assignedTable.startedAt || order.cuttingStartedAt) && (
                      <span>
                        Started: <strong>{formatDateTime(assignedTable.startedAt || order.cuttingStartedAt)}</strong>
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {!isCuttingInProgress && !isCuttingPaused && onStartCutting && canStartCutting && (
                      <Button variant="primary" size="sm" disabled={isBusy} onClick={() => runCuttingAction(onStartCutting)}>
                        <Play size={13} />
                        <span>Start Cutting</span>
                      </Button>
                    )}
                    {isCuttingInProgress && !isCuttingPaused && onPauseCutting && canPauseCutting && (
                      <Button variant="secondary" size="sm" disabled={isBusy} onClick={() => runCuttingAction(onPauseCutting)}>
                        <Pause size={13} />
                        <span>Pause Cutting</span>
                      </Button>
                    )}
                    {isCuttingPaused && onResumeCutting && canResumeCutting && (
                      <Button variant="primary" size="sm" disabled={isBusy} onClick={() => runCuttingAction(onResumeCutting)}>
                        <Play size={13} />
                        <span>Resume Cutting</span>
                      </Button>
                    )}
                    {(isCuttingInProgress || isCuttingPaused) && onCompleteCutting && canCompleteCutting && (
                      <Button variant="dark" size="sm" disabled={isBusy} onClick={() => runCuttingAction(onCompleteCutting)}>
                        <CheckCircle2 size={13} />
                        <span>Complete Cutting</span>
                      </Button>
                    )}
                    {onReassignCuttingTable && canAssignCutting && (
                      <Button variant="secondary" size="sm" disabled={isBusy} onClick={() => setTableModalOpen(true)}>
                        <ArrowLeftRight size={13} />
                        <span>Reassign Table</span>
                      </Button>
                    )}
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, color: 'var(--color-ink-secondary)' }}>
                    This order is in the Cutting stage and waiting in the Collection Line.
                  </span>
                  {onAssignCuttingTable && canAssignCutting && (
                    <Button variant="primary" size="sm" disabled={isBusy} onClick={() => setTableModalOpen(true)}>
                      <Scissors size={13} />
                      <span>Assign Cutting Table</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3-Column Spec Summary Card */}
          <div className="crm-stack" style={{ gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span className="ui-field__label" style={{ margin: 0 }}>
                Order Details
              </span>
              {canEditDetailsSection && (
                <Button
                  type="button"
                  variant={editingDetails ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setEditingDetails((v) => !v)}
                >
                  {editingDetails ? (
                    <>
                      <Check size={14} />
                      <span>Done Editing Details</span>
                    </>
                  ) : (
                    <>
                      <Pencil size={13} />
                      <span>Edit Order Details</span>
                    </>
                  )}
                </Button>
              )}
            </div>

            {editingDetails ? (
              <div className="od-specs-card" style={{ gap: 12 }}>
                {canEditOrder && (
                <div>
                  <label className="od-spec__label" htmlFor="od-edit-bill">Bill No (Optional)</label>
                  <input
                    id="od-edit-bill"
                    type="text"
                    className={`ui-input ui-input--sm ${duplicateBillError ? 'ui-input--error' : ''}`}
                    placeholder="e.g. AP-1089"
                    maxLength={32}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={billNo}
                    onChange={(e) => setBillNo(e.target.value)}
                  />
                  {duplicateBillError && (
                    <span className="ui-field__error" role="alert">{duplicateBillError}</span>
                  )}
                </div>
                )}
                {canEditBookingMeta && (
                  <>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-title">Order Title</label>
                      <input
                        id="od-edit-title"
                        type="text"
                        className="ui-input ui-input--sm"
                        maxLength={200}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-placed-by">Order Placed By</label>
                      <input
                        id="od-edit-placed-by"
                        type="text"
                        className="ui-input ui-input--sm"
                        maxLength={120}
                        value={orderPlacedBy}
                        onChange={(e) => setOrderPlacedBy(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-customer-phone">Party Mobile</label>
                      <input
                        id="od-edit-customer-phone"
                        type="tel"
                        className="ui-input ui-input--sm"
                        placeholder="10-digit mobile number"
                        maxLength={32}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-designer">Designer</label>
                      <input
                        id="od-edit-designer"
                        type="text"
                        className="ui-input ui-input--sm"
                        maxLength={120}
                        value={designer}
                        onChange={(e) => setDesigner(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-cutting-master">Cutting Master</label>
                      <input
                        id="od-edit-cutting-master"
                        type="text"
                        className="ui-input ui-input--sm"
                        maxLength={120}
                        value={cuttingMaster}
                        onChange={(e) => setCuttingMaster(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-party-date">Party Booking Date</label>
                      <input
                        id="od-edit-party-date"
                        type="date"
                        className="ui-input ui-input--sm"
                        value={partyBookingDate}
                        onChange={(e) => setPartyBookingDate(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-factory-date">Factory Booking Date</label>
                      <input
                        id="od-edit-factory-date"
                        type="date"
                        className="ui-input ui-input--sm"
                        value={factoryBookingDate}
                        onChange={(e) => setFactoryBookingDate(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="od-spec__label" htmlFor="od-edit-due-date">Delivery Date</label>
                      <input
                        id="od-edit-due-date"
                        type="date"
                        className="ui-input ui-input--sm"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', paddingTop: 14 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={markUrgent}
                          onChange={(e) => setMarkUrgent(e.target.checked)}
                        />
                        <span>Mark Urgent</span>
                      </label>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="od-specs-card">
                <div>
                  <div className="od-spec__label">Party Name</div>
                  <div className="od-spec__value">{order.customerName}</div>
                  <div className="od-spec__sub">
                    Mobile: {customerPhone || order.customerPhone || '—'} · Party Booked: {partyBookingDate || order.partyBookingDate || order.createdAt}
                  </div>
                </div>
                <div>
                  <div className="od-spec__label">Order / Bill No</div>
                  <div className="od-spec__value">
                    Order No. {order.id} · {billNo.trim() ? billNo.trim().toUpperCase() : '—'}
                  </div>
                  <div className="od-spec__sub">Placed by {orderPlacedBy || order.orderPlacedBy || order.customerName}</div>
                </div>
                <div>
                  <div className="od-spec__label">Product Type</div>
                  <div className="od-spec__value">{order.productType || 'T-shirt'}</div>
                  <div className="od-spec__sub">Total Qty: {resolvedTotalQty.toLocaleString()}</div>
                </div>
                <div>
                  <div className="od-spec__label">Designer</div>
                  <div className="od-spec__value">{designer || order.designer || '—'}</div>
                  <div className="od-spec__sub">Factory Booked: {factoryBookingDate || order.factoryBookingDate || order.createdAt}</div>
                </div>
                <div>
                  <div className="od-spec__label">Cutting Master</div>
                  <div className="od-spec__value">{cuttingMaster || order.cuttingMaster || '—'}</div>
                  <div className="od-spec__sub">Factory Floor</div>
                </div>
                <div>
                  <div className="od-spec__label">Delivery Date</div>
                  <div className="od-spec__value">{dueDate || order.dueDate}</div>
                  <div className="od-spec__sub">{markUrgent ? 'Urgent' : order.priority} Priority</div>
                </div>
              </div>
            )}
          </div>

          {/* Size Breakdown Table */}
          <div className="crm-stack" style={{ gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span className="ui-field__label" style={{ margin: 0 }}>
                Size Breakdown &amp; Quantity ({resolvedTotalQty.toLocaleString()} pcs)
              </span>
              {canEditOrder && !isEventOrder && (
                <Button
                  type="button"
                  variant={editingQty ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setEditingQty((v) => !v)}
                >
                  {editingQty ? (
                    <>
                      <Check size={14} />
                      <span>Done Editing Qty</span>
                    </>
                  ) : grandTotal > 0 ? (
                    <>
                      <Pencil size={13} />
                      <span>Edit / Add Quantity</span>
                    </>
                  ) : (
                    <>
                      <Plus size={14} />
                      <span>Add Quantity</span>
                    </>
                  )}
                </Button>
              )}
              {isEventOrder && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveTab('sheet')}
                >
                  <Printer size={13} />
                  <span>View {eventTeamCount} Teams on Order Sheet</span>
                </Button>
              )}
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
                    <td className="size-matrix__row-label">
                      {['Tracks', 'Shorts'].includes(order.productType) ? 'WAIST' : 'HALF'}
                    </td>
                    {garmentSizes.map((sz) => (
                      <td key={sz}>
                        {editingQty ? (
                          <input
                            type="number"
                            min={0}
                            className="size-matrix__input"
                            value={sizeGrid.half?.[sz] || ''}
                            placeholder="0"
                            onChange={(e) => updateSizeCell('half', sz, e.target.value)}
                            aria-label={`${['Tracks', 'Shorts'].includes(order.productType) ? 'Waist' : 'Half sleeve'} size ${sz}`}
                          />
                        ) : (
                          sizeGrid.half?.[sz] || ''
                        )}
                      </td>
                    ))}
                    <td style={{ fontWeight: 600 }}>
                      {garmentSizes.reduce((s, sz) => s + (Number(sizeGrid.half?.[sz]) || 0), 0)}
                    </td>
                  </tr>
                  <tr>
                    <td className="size-matrix__row-label">
                      {['Tracks', 'Shorts'].includes(order.productType) ? 'T-SHIRT' : 'FULL'}
                    </td>
                    {garmentSizes.map((sz) => (
                      <td key={sz}>
                        {editingQty ? (
                          <input
                            type="number"
                            min={0}
                            className="size-matrix__input"
                            value={sizeGrid.full?.[sz] || ''}
                            placeholder="0"
                            onChange={(e) => updateSizeCell('full', sz, e.target.value)}
                            aria-label={`${['Tracks', 'Shorts'].includes(order.productType) ? 'T-Shirt' : 'Full sleeve'} size ${sz}`}
                          />
                        ) : (
                          sizeGrid.full?.[sz] || ''
                        )}
                      </td>
                    ))}
                    <td style={{ fontWeight: 600 }}>
                      {garmentSizes.reduce((s, sz) => s + (Number(sizeGrid.full?.[sz]) || 0), 0)}
                    </td>
                  </tr>
                  <tr className="size-matrix__total-row">
                    <td className="size-matrix__row-label">Total</td>
                    {garmentSizes.map((sz) => (
                      <td key={sz}>{perSize[sz] || ''}</td>
                    ))}
                    <td className="size-matrix__grand">{grandTotal}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Design Images (up to 3, no PDF uploads) */}
          <div>
            <div className="ui-field">
              <span className="ui-field__label">Order Images ({orderImages.length})</span>
              {orderImages.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 6 }}>
                  {orderImages.map((img) => (
                    <div
                      key={img.imageId || img.label}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: 8,
                        borderRadius: 10,
                        border: '1px solid var(--color-border)',
                        backgroundColor: 'var(--color-bg-surface)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        {safeMediaUrl(img.url, { allowBlob: true }) && (
                          <img
                            src={safeMediaUrl(img.url, { allowBlob: true })}
                            alt={img.label}
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 8,
                              objectFit: 'cover',
                              border: '1px solid var(--color-border)',
                            }}
                          />
                        )}
                        <span
                          style={{
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: 'var(--color-ink-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {img.label}
                        </span>
                      </div>
                      {(canEditOrder ||
                        (canUploadImages &&
                          !(order.images || []).some(
                            (oImg) => oImg.storagePath === img.storagePath
                          ))) && (
                        <button
                          type="button"
                          className="ui-icon-btn"
                          disabled={isBusy}
                          onClick={() => handleRemoveImage(img)}
                          aria-label={`Remove ${img.label}`}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {orderImages.length < 3 && canUploadImages && (
                <label
                  htmlFor="od-design-upload"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: '1.5px dashed var(--color-border-strong)',
                    backgroundColor: 'var(--color-bg-muted)',
                    color: 'var(--color-ink-secondary)',
                    fontSize: 12.5,
                    fontWeight: 500,
                    cursor: isBusy ? 'not-allowed' : 'pointer',
                    opacity: isBusy ? 0.6 : 1,
                  }}
                >
                  <Upload size={14} color="var(--color-blue-primary)" />
                  <span>
                    {uploadingMedia
                      ? 'Uploading...'
                      : `Upload images (${orderImages.length}/3 max · PNG, JPG, WebP · max 5 MB)`}
                  </span>
                  <input
                    id="od-design-upload"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    disabled={isBusy}
                    className="sr-only"
                    onChange={handleDesignUpload}
                  />
                </label>
              )}
            </div>
          </div>

          {/* Floor Controls & Notes */}
          <div className="form-grid-2">
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="order-staff-assign">
                Assigned Staff
              </label>
              {isAdmin ? (
                <select
                  id="order-staff-assign"
                  className="ui-input ui-input--sm ui-select"
                  value={assignedStaffId}
                  onChange={(e) => setAssignedStaffId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {staffList.map((stf) => (
                    <option key={stf.id} value={stf.id}>
                      {stf.name} ({stf.department})
                    </option>
                  ))}
                </select>
              ) : (
                <div
                  style={{
                    height: 38,
                    padding: '0 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    fontSize: 13,
                  }}
                >
                  {assignedStaff ? `${assignedStaff.name} (${assignedStaff.department})` : 'Unassigned'}
                </div>
              )}
            </div>

            <div className="ui-field">
              <label className="ui-field__label" htmlFor="order-attention-toggle">
                Attention Flag
              </label>
              <label
                htmlFor="order-attention-toggle"
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                <input
                  id="order-attention-toggle"
                  type="checkbox"
                  checked={attentionFlag}
                  disabled={!canEditOrder}
                  onChange={(e) => setAttentionFlag(e.target.checked)}
                />
                <AlertTriangle size={14} color={attentionFlag ? '#b45309' : '#64748b'} />
                <span>Flag as Needs Attention</span>
              </label>
            </div>
          </div>

          <div className="ui-field">
            <label className="ui-field__label" htmlFor="order-customer-note">
              Customer-Visible Progress Note
            </label>
            <textarea
              id="order-customer-note"
              className="ui-input ui-textarea"
              value={customerNote}
              readOnly={!canEditOrder}
              onChange={(e) => setCustomerNote(e.target.value)}
              placeholder="Visible to customer in their portal..."
            />
          </div>
            </>
          )}
        </div>
      </Modal>

      <AssignCuttingTableModal
        open={tableModalOpen}
        order={order}
        cuttingTables={cuttingTables}
        orders={orders}
        isReassign={Boolean(assignedTable)}
        onClose={() => setTableModalOpen(false)}
        onConfirm={async (orderId, tableId) => {
          setModalError('');
          setSaving(true);
          try {
            if (assignedTable) {
              await onReassignCuttingTable?.(orderId, tableId);
            } else {
              await onAssignCuttingTable?.(orderId, tableId);
            }
            setTableModalOpen(false);
          } catch (err) {
            setModalError(extractFirebaseErrorMessage(err, 'Unable to update cutting table assignment.'));
            setTableModalOpen(false);
          } finally {
            setSaving(false);
          }
        }}
      />

      {/* Admin-Only Delete Confirmation Modal */}
      <Modal
        open={deleteConfirmOpen}
        onClose={saving ? undefined : () => setDeleteConfirmOpen(false)}
        title={`Delete Order No. ${order.id}?`}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => setDeleteConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="danger" loading={saving} disabled={saving} onClick={handleDelete}>
              <Trash2 size={14} />
              <span>Delete This Order Only</span>
            </Button>
          </>
        }
      >
        <div className="crm-stack" style={{ gap: 12 }}>
          <div className="ui-alert ui-alert--error" role="alert">
            <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong>Permanent Action:</strong> Order No. <strong>{order.id}</strong> for{' '}
              <strong>{order.customerName}</strong> ({resolvedTotalQty.toLocaleString()} pcs
              {isEventOrder ? ` · ${eventTeamCount} teams` : ''}) will be permanently removed.
            </div>
          </div>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-ink-secondary)', lineHeight: 1.5 }}>
            <strong>Customer data stays safe:</strong> Only this specific order will be deleted. The
            party record, mobile number, Customer Portal login, and any other orders for this
            customer will <strong>not</strong> be affected.
          </p>
        </div>
      </Modal>

      {/* Redo / Move Back Approval Modal */}
      <Modal
        open={redoModalOpen}
        onClose={saving ? undefined : () => setRedoModalOpen(false)}
        title={`Redo / Move Back — Order No. ${order.id}`}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => setRedoModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={saving || !redoTargetStageId}
              onClick={handleConfirmRedo}
            >
              <RotateCcw size={14} />
              <span>Confirm Redo</span>
            </Button>
          </>
        }
      >
        <div className="crm-stack" style={{ gap: 12 }}>
          {redoError && (
            <div className="ui-alert ui-alert--error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{redoError}</span>
            </div>
          )}
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="od-redo-stage">
              Return Order To Stage
            </label>
            <select
              id="od-redo-stage"
              className="ui-input ui-select"
              value={redoTargetStageId}
              onChange={(e) => setRedoTargetStageId(e.target.value)}
            >
              {reversibleStages.map((stg) => (
                <option key={stg.id} value={stg.id}>
                  {stg.name}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="od-redo-reason">
              Redo Reason (Required for Audit Trail)
            </label>
            <textarea
              id="od-redo-reason"
              className="ui-input ui-textarea"
              placeholder="e.g. Color correction requested by party, wrong count approved..."
              maxLength={500}
              value={redoReason}
              onChange={(e) => setRedoReason(e.target.value)}
            />
          </div>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--color-ink-muted)', lineHeight: 1.45 }}>
            Reopening an earlier stage resets the visual timeline for later stages back to waiting.
            Full permanent approval and redo history stays saved in Staff Approvals &amp; Audit Logs.
          </p>
        </div>
      </Modal>
    </>
  );
}
