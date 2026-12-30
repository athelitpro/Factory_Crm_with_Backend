import {
  browserLocalPersistence,
  browserSessionPersistence,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  auth,
  callFunction,
  db,
  extractFirebaseErrorMessage,
  FIRESTORE_COLLECTIONS,
  isFirebaseConfigured,
  storage,
} from '../../../../shared/firebase';
import { DEFAULT_STAGES, GARMENT_SIZES, MEDIA_LIMITS, STAFF_DEPARTMENTS } from '../../../../shared/constants';
import { validateMediaFile } from './crmRepository';

export const AUDIT_LOGS_PAGE_SIZE = 200;
export const STAGE_APPROVALS_PAGE_SIZE = 300;
export const OWN_APPROVALS_PAGE_SIZE = 100;
export const ORDERS_PAGE_SIZE = 500;
export const CUSTOMERS_PAGE_SIZE = 500;
export const STAFF_PAGE_SIZE = 200;

function mapFirebaseAuthUser(fbUser, claims = {}) {
  const role = claims.role;
  return {
    uid: fbUser.uid,
    staffId: claims.staffId || '',
    role,
    name: fbUser.displayName || fbUser.email || (role === 'admin' ? 'Factory Admin' : 'Factory Staff'),
    email: fbUser.email || '',
    title: role === 'admin' ? 'Factory Operations Admin' : 'Factory Staff',
  };
}

let signInValidationDepth = 0;

export async function signInFactoryUser({ email, password, expectedRole, rememberMe }) {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized. Check your .env.local configuration.');
  }
  const cleanEmail = String(email || '').trim();
  await setPersistence(
    auth,
    rememberMe ? browserLocalPersistence : browserSessionPersistence
  );

  let cred;
  signInValidationDepth += 1;
  try {
    try {
      cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      throw new Error(extractFirebaseErrorMessage(err, 'Invalid email or password.'));
    }

    const tokenResult = await cred.user.getIdTokenResult(true);
    const role = tokenResult.claims?.role;

    if (role !== 'admin' && role !== 'staff') {
      await signOut(auth);
      throw new Error('This account is not authorized for the Factory CRM.');
    }

    if (expectedRole && role !== expectedRole) {
      await signOut(auth);
      const actualLabel = role === 'admin' ? 'Admin Login' : 'Staff Login';
      throw new Error(
        `Your account has ${role.toUpperCase()} permissions. Switch to the "${actualLabel}" tab to sign in.`
      );
    }

    return mapFirebaseAuthUser(cred.user, tokenResult.claims);
  } finally {
    signInValidationDepth = Math.max(0, signInValidationDepth - 1);
  }
}

export async function sendFactoryPasswordReset(email) {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized.');
  }
  try {
    await sendPasswordResetEmail(auth, String(email || '').trim());
  } catch (err) {
    throw new Error(extractFirebaseErrorMessage(err, 'Unable to send password reset email.'));
  }
}

export async function signOutFactory() {
  if (!auth) return;
  await signOut(auth);
}

export async function reauthenticateFactoryUser(currentPassword) {
  if (!auth?.currentUser || !auth.currentUser.email) {
    throw new Error('You must be signed in to re-authenticate.');
  }
  const cred = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
  await reauthenticateWithCredential(auth.currentUser, cred);
  await auth.currentUser.getIdToken(true);
}

export async function refreshFactoryAuthToken() {
  if (auth?.currentUser) {
    await auth.currentUser.getIdToken(true);
  }
}

export function subscribeFactoryAuth(onUser, onAuthError) {
  if (!isFirebaseConfigured() || !auth) {
    onUser(null);
    return () => {};
  }

  return onAuthStateChanged(
    auth,
    async (fbUser) => {
      if (signInValidationDepth > 0) {
        return;
      }
      if (!fbUser) {
        onUser(null);
        return;
      }
      try {
        const tokenResult = await fbUser.getIdTokenResult(false);
        const role = tokenResult.claims?.role;
        if (role !== 'admin' && role !== 'staff') {
          await signOut(auth);
          onUser(null);
          return;
        }
        onUser(mapFirebaseAuthUser(fbUser, tokenResult.claims));
      } catch (err) {
        onAuthError?.(extractFirebaseErrorMessage(err, 'Session validation failed.'));
        await signOut(auth).catch(() => null);
        onUser(null);
      }
    },
    (err) => {
      onAuthError?.(extractFirebaseErrorMessage(err, 'Authentication listener error.'));
      onUser(null);
    }
  );
}

export function subscribeOwnStaffProfile(staffId, onProfile, onError) {
  if (!db || !staffId) return () => {};
  return onSnapshot(
    doc(db, FIRESTORE_COLLECTIONS.STAFF, staffId),
    (snap) => {
      if (!snap.exists()) {
        onProfile?.(null);
        return;
      }
      onProfile?.({ id: snap.id, ...snap.data() });
    },
    (err) => {
      onError?.(extractFirebaseErrorMessage(err, 'Failed to sync staff permissions.'));
    }
  );
}

export function subscribeOwnApprovals(staffId, { onData, onError }) {
  if (!db || !staffId) return () => {};
  const q = query(
    collection(db, FIRESTORE_COLLECTIONS.STAGE_APPROVALS),
    where('actorStaffId', '==', staffId),
    orderBy('timestamp', 'desc'),
    limit(OWN_APPROVALS_PAGE_SIZE)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData?.(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    },
    (err) => {
      onError?.(extractFirebaseErrorMessage(err, 'Unable to load your approvals.'));
    }
  );
}

export function subscribeFactoryWorkspace(role, handlers) {
  if (!db) return () => {};

  const unsubs = [];
  const loadedKeys = new Set();
  const requiredKeys =
    role === 'admin'
      ? [
          'stages',
          'orders',
          'cuttingTables',
          'activityLog',
          'factorySettings',
          'customers',
          'staffList',
          'auditLogs',
          'stageApprovals',
          'customerMessages',
        ]
      : ['stages', 'orders', 'cuttingTables', 'activityLog', 'factorySettings'];

  const markReady = (key) => {
    loadedKeys.add(key);
    if (requiredKeys.every((k) => loadedKeys.has(k))) {
      handlers.onReady?.();
    }
  };

  const handleListenerError = (label, err) => {
    handlers.onError?.(
      `Failed to sync ${label}: ${extractFirebaseErrorMessage(err, 'Permission or network error.')}`
    );
  };

  unsubs.push(
    onSnapshot(
      query(collection(db, FIRESTORE_COLLECTIONS.WORKFLOW_STAGES), orderBy('orderIndex', 'asc')),
      (snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        handlers.onStages?.(items.length > 0 ? items : DEFAULT_STAGES);
        markReady('stages');
      },
      (err) => {
        handleListenerError('workflow stages', err);
        markReady('stages');
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, FIRESTORE_COLLECTIONS.ORDERS),
        orderBy('createdAt', 'desc'),
        limit(ORDERS_PAGE_SIZE)
      ),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
        handlers.onOrders?.(items, snap.docs.length >= ORDERS_PAGE_SIZE);
        markReady('orders');
      },
      (err) => {
        handleListenerError('orders', err);
        markReady('orders');
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, FIRESTORE_COLLECTIONS.CUTTING_TABLES), orderBy('tableNumber', 'asc')),
      (snap) => {
        handlers.onCuttingTables?.(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        markReady('cuttingTables');
      },
      (err) => {
        handleListenerError('cutting tables', err);
        markReady('cuttingTables');
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, FIRESTORE_COLLECTIONS.ACTIVITY_LOGS),
        orderBy('timestamp', 'desc'),
        limit(50)
      ),
      (snap) => {
        handlers.onActivityLog?.(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        markReady('activityLog');
      },
      (err) => {
        handleListenerError('activity feed', err);
        markReady('activityLog');
      }
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, FIRESTORE_COLLECTIONS.FACTORY_SETTINGS, 'default'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          handlers.onFactorySettings?.(data);
          handlers.onGarmentSizes?.(
            Array.isArray(data.garmentSizes) && data.garmentSizes.length > 0
              ? data.garmentSizes
              : GARMENT_SIZES
          );
          handlers.onStaffDepartments?.(
            Array.isArray(data.staffDepartments) && data.staffDepartments.length > 0
              ? data.staffDepartments
              : STAFF_DEPARTMENTS
          );
        }
        markReady('factorySettings');
      },
      (err) => {
        handleListenerError('factory settings', err);
        markReady('factorySettings');
      }
    )
  );

  // Admin-only collections (Staff token lacks Firestore read permission for these collections)
  if (role === 'admin') {
    unsubs.push(
      onSnapshot(
        query(
          collection(db, FIRESTORE_COLLECTIONS.CUSTOMERS),
          orderBy('name', 'asc'),
          limit(CUSTOMERS_PAGE_SIZE)
        ),
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
          handlers.onCustomers?.(items, snap.docs.length >= CUSTOMERS_PAGE_SIZE);
          markReady('customers');
        },
        (err) => {
          handleListenerError('customers', err);
          markReady('customers');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, FIRESTORE_COLLECTIONS.STAFF),
          orderBy('name', 'asc'),
          limit(STAFF_PAGE_SIZE)
        ),
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
          handlers.onStaffList?.(items, snap.docs.length >= STAFF_PAGE_SIZE);
          markReady('staffList');
        },
        (err) => {
          handleListenerError('staff roster', err);
          markReady('staffList');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, FIRESTORE_COLLECTIONS.AUDIT_LOGS),
          orderBy('timestamp', 'desc'),
          limit(AUDIT_LOGS_PAGE_SIZE)
        ),
        (snap) => {
          handlers.onAuditLogs?.(
            snap.docs.map((d) => ({ auditId: d.id, ...d.data() })),
            snap.docs.length >= AUDIT_LOGS_PAGE_SIZE
          );
          markReady('auditLogs');
        },
        (err) => {
          handleListenerError('audit logs', err);
          markReady('auditLogs');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, FIRESTORE_COLLECTIONS.STAGE_APPROVALS),
          orderBy('timestamp', 'desc'),
          limit(STAGE_APPROVALS_PAGE_SIZE)
        ),
        (snap) => {
          handlers.onStageApprovals?.(
            snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          );
          markReady('stageApprovals');
        },
        (err) => {
          handleListenerError('stage approvals', err);
          markReady('stageApprovals');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, FIRESTORE_COLLECTIONS.CUSTOMER_MESSAGES),
          orderBy('createdAt', 'desc'),
          limit(200)
        ),
        (snap) => {
          handlers.onCustomerMessages?.(
            snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          );
          markReady('customerMessages');
        },
        (err) => {
          handleListenerError('customer messages', err);
          markReady('customerMessages');
        }
      )
    );
  } else {
    handlers.onCustomers?.([]);
    handlers.onStaffList?.([]);
    handlers.onAuditLogs?.([], false);
    handlers.onStageApprovals?.([]);
    handlers.onCustomerMessages?.([]);
  }

  return () => {
    unsubs.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    });
  };
}

export async function fetchOlderAuditLogs(lastTimestamp, pageSize = AUDIT_LOGS_PAGE_SIZE) {
  if (!db || !lastTimestamp) {
    return { items: [], hasMore: false };
  }
  const snap = await getDocs(
    query(
      collection(db, FIRESTORE_COLLECTIONS.AUDIT_LOGS),
      orderBy('timestamp', 'desc'),
      startAfter(lastTimestamp),
      limit(pageSize)
    )
  );
  const items = snap.docs.map((d) => ({ auditId: d.id, ...d.data() }));
  return {
    items,
    hasMore: snap.docs.length >= pageSize,
  };
}

export async function fetchMoreOrders(lastCreatedAt, pageSize = ORDERS_PAGE_SIZE) {
  if (!db || !lastCreatedAt) {
    return { items: [], hasMore: false };
  }
  const snap = await getDocs(
    query(
      collection(db, FIRESTORE_COLLECTIONS.ORDERS),
      orderBy('createdAt', 'desc'),
      startAfter(lastCreatedAt),
      limit(pageSize)
    )
  );
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    items,
    hasMore: snap.docs.length >= pageSize,
  };
}

export async function fetchMoreCustomers(lastName, pageSize = CUSTOMERS_PAGE_SIZE) {
  if (!db || !lastName) {
    return { items: [], hasMore: false };
  }
  const snap = await getDocs(
    query(
      collection(db, FIRESTORE_COLLECTIONS.CUSTOMERS),
      orderBy('name', 'asc'),
      startAfter(lastName),
      limit(pageSize)
    )
  );
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    items,
    hasMore: snap.docs.length >= pageSize,
  };
}

export function subscribeArchivedOrders(scope, { onData, onError }) {
  if (!db) return () => {};

  const { year, month, dateKey } = scope || {};
  const colRef = collection(db, FIRESTORE_COLLECTIONS.ARCHIVED_ORDERS);

  let q;
  if (dateKey) {
    q = query(
      colRef,
      where('dispatchDateKey', '==', dateKey),
      orderBy('dispatchedAt', 'desc'),
      limit(250)
    );
  } else if (typeof month === 'number' && !Number.isNaN(month)) {
    q = query(
      colRef,
      where('dispatchYear', '==', year),
      where('dispatchMonth', '==', month),
      orderBy('dispatchedAt', 'desc'),
      limit(350)
    );
  } else {
    q = query(
      colRef,
      where('dispatchYear', '==', year),
      orderBy('dispatchedAt', 'desc'),
      limit(500)
    );
  }

  return onSnapshot(
    q,
    (snap) => {
      onData?.(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    },
    (err) => {
      onError?.(extractFirebaseErrorMessage(err, 'Unable to load order history.'));
    }
  );
}

// Cloud Storage Upload Helpers
function sanitizeFileExtension(fileName, fallbackExt) {
  const match = /\.([a-z0-9]{1,8})$/i.exec(String(fileName || ''));
  return match ? match[1].toLowerCase() : fallbackExt;
}

export async function uploadOrderImage(orderId, file, onProgress) {
  if (!storage) {
    throw new Error('Firebase Storage is not initialized.');
  }
  const cleanOrderId = String(orderId || '').trim().toUpperCase();
  if (!cleanOrderId) {
    throw new Error('Order number is required before uploading design images.');
  }
  const validationErr = validateMediaFile(file, 'image');
  if (validationErr) {
    throw new Error(validationErr);
  }

  const ext = sanitizeFileExtension(file.name, 'png');
  const imageId = `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const path = `orders/${cleanOrderId}/images/${imageId}`;
  const fileRef = storageRef(storage, path);

  const task = uploadBytesResumable(fileRef, file, {
    contentType: file.type || MEDIA_LIMITS.IMAGE_MIME_TYPES[0],
  });

  await new Promise((resolve, reject) => {
    task.on(
      'state_changed',
      (snap) => {
        if (snap.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => reject(new Error(extractFirebaseErrorMessage(err, 'Image upload failed.'))),
      resolve
    );
  });

  const url = await getDownloadURL(fileRef);
  return {
    imageId,
    label: file.name || imageId,
    mimeType: file.type || 'image/png',
    storagePath: path,
    url,
    uploadedAt: new Date().toISOString(),
  };
}

export async function uploadOrderDocument(orderId, file, onProgress) {
  if (!storage) {
    throw new Error('Firebase Storage is not initialized.');
  }
  const cleanOrderId = String(orderId || '').trim().toUpperCase();
  if (!cleanOrderId) {
    throw new Error('Order number is required before uploading PDF documents.');
  }
  const validationErr = validateMediaFile(file, 'pdf');
  if (validationErr) {
    throw new Error(validationErr);
  }

  const documentId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.pdf`;
  const path = `orders/${cleanOrderId}/documents/${documentId}`;
  const fileRef = storageRef(storage, path);

  const task = uploadBytesResumable(fileRef, file, {
    contentType: 'application/pdf',
  });

  await new Promise((resolve, reject) => {
    task.on(
      'state_changed',
      (snap) => {
        if (snap.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => reject(new Error(extractFirebaseErrorMessage(err, 'PDF upload failed.'))),
      resolve
    );
  });

  const url = await getDownloadURL(fileRef);
  return {
    documentId,
    fileName: file.name || documentId,
    fileSize: file.size,
    mimeType: 'application/pdf',
    storagePath: path,
    url,
    uploadedAt: new Date().toISOString(),
  };
}

export async function deleteStorageObjectBestEffort(storagePath) {
  if (!storage || !storagePath || !String(storagePath).startsWith('orders/')) return;
  try {
    await deleteObject(storageRef(storage, storagePath));
  } catch {
    // Server removes old Storage paths on save/delete as well
  }
}

export function createIdempotencyKey(prefix = 'req') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// Cloud Functions Wrappers
export const factoryApi = {
  previewNextNumbers: () => callFunction('previewNextNumbers'),
  createOrder: (payload) => callFunction('createOrder', payload),
  updateOrder: (orderId, patch) => callFunction('updateOrder', { orderId, patch }),
  moveOrderStage: (orderId, targetStageId, customerNote, extra = {}) =>
    callFunction('moveOrderStage', {
      orderId,
      targetStageId,
      ...(customerNote !== undefined ? { customerNote } : {}),
      ...(extra.targetStageStatus !== undefined ? { targetStageStatus: extra.targetStageStatus } : {}),
      ...(extra.overrideReason !== undefined ? { overrideReason: extra.overrideReason } : {}),
    }),
  deleteOrder: (orderId) => callFunction('deleteOrder', { orderId }),
  markOrderDispatched: (orderId, pendingMedia) =>
    callFunction(
      'markOrderDispatched',
      pendingMedia ? { orderId, pendingMedia } : { orderId }
    ),

  assignCuttingTable: (orderId, tableId) =>
    callFunction('assignCuttingTable', { orderId, tableId }),
  reassignCuttingTable: (orderId, newTableId) =>
    callFunction('reassignCuttingTable', { orderId, newTableId }),
  startCutting: (orderId) => callFunction('startCutting', { orderId }),
  pauseCutting: (orderId) => callFunction('pauseCutting', { orderId }),
  resumeCutting: (orderId) => callFunction('resumeCutting', { orderId }),
  completeCutting: (orderId) => callFunction('completeCutting', { orderId }),

  addCuttingTable: (name, idempotencyKey) =>
    callFunction('addCuttingTable', {
      name,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    }),
  renameCuttingTable: (tableId, name) =>
    callFunction('renameCuttingTable', { tableId, name }),
  toggleCuttingTableActive: (tableId, isActive) =>
    callFunction('toggleCuttingTableActive', {
      tableId,
      ...(isActive !== undefined ? { isActive } : {}),
    }),
  setCuttingTableStatus: (tableId, status) =>
    callFunction('setCuttingTableStatus', { tableId, status }),

  addWorkflowStage: (name, description, idempotencyKey) =>
    callFunction('addWorkflowStage', {
      name,
      description,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    }),
  renameWorkflowStage: (stageId, name, description) =>
    callFunction('renameWorkflowStage', { stageId, name, description }),
  moveWorkflowStageOrder: (stageId, direction) =>
    callFunction('moveWorkflowStageOrder', { stageId, direction }),
  deleteWorkflowStage: (stageId) => callFunction('deleteWorkflowStage', { stageId }),
  resetWorkflowStages: () => callFunction('resetWorkflowStages'),

  addCustomer: (payload) => callFunction('addCustomer', payload),
  updateCustomer: (customerId, patch) =>
    callFunction('updateCustomer', { customerId, patch }),
  unlinkCustomerLogin: (customerId) =>
    callFunction('unlinkCustomerLogin', { customerId }),

  createStaffAccount: (payload) => callFunction('createStaffAccount', payload),
  updateStaffAccount: (staffId, patch) =>
    callFunction('updateStaffAccount', { staffId, patch }),
  updateOwnProfile: (payload) => callFunction('updateOwnProfile', payload),
  resendStaffPasswordSetupEmail: (staffId) =>
    callFunction('resendStaffPasswordSetupEmail', { staffId }),

  updateFactorySettings: (patch) => callFunction('updateFactorySettings', patch),
  updateGarmentSizes: (garmentSizes) =>
    callFunction('updateGarmentSizes', { garmentSizes }),
  updateStaffDepartments: (staffDepartments) =>
    callFunction('updateStaffDepartments', { staffDepartments }),
  updateDepartmentTemplate: (payload) =>
    callFunction('updateDepartmentTemplate', payload),

  markMessageReviewed: (messageId) =>
    callFunction('markMessageReviewed', { messageId }),
};
