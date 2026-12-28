import {
  RecaptchaVerifier,
  onAuthStateChanged,
  signInWithPhoneNumber,
  signOut,
} from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import {
  auth,
  callFunction,
  db,
  extractFirebaseErrorMessage,
  FIRESTORE_COLLECTIONS,
  isFirebaseConfigured,
} from '../../../../shared/firebase';
import {
  DEFAULT_STAGES,
  formatIndianPhoneDisplay,
  toIndianE164Phone,
} from '../../../../shared/constants';

let claimingInProgress = false;
let activeRecaptcha = null;
let cachedProfile = null;
const authSubscribers = new Set();

function notifyAuthSubscribers(user) {
  for (const cb of authSubscribers) {
    cb(user);
  }
}

export function clearCustomerRecaptcha() {
  if (activeRecaptcha) {
    try {
      activeRecaptcha.clear();
    } catch {
      // Ignore cleanup errors if element already unmounted
    }
    activeRecaptcha = null;
  }
}

function getOrCreateRecaptchaVerifier(containerId = 'customer-recaptcha-container') {
  clearCustomerRecaptcha();
  const container = typeof document !== 'undefined' ? document.getElementById(containerId) : null;
  if (container) {
    container.innerHTML = '';
  }
  activeRecaptcha = new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
  });
  return activeRecaptcha;
}

export async function sendCustomerOtp(phoneInput, containerId = 'customer-recaptcha-container') {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized. Check your environment configuration.');
  }
  const e164 = toIndianE164Phone(phoneInput);
  if (!e164) {
    throw new Error('Enter a valid 10-digit Indian mobile number.');
  }

  const verifier = getOrCreateRecaptchaVerifier(containerId);
  try {
    const confirmationResult = await signInWithPhoneNumber(auth, e164, verifier);
    return {
      confirmationResult,
      e164Phone: e164,
      displayPhone: formatIndianPhoneDisplay(e164),
    };
  } catch (err) {
    clearCustomerRecaptcha();
    throw new Error(
      extractFirebaseErrorMessage(err, 'Unable to send OTP to this mobile number.')
    );
  }
}

export async function verifyCustomerOtpAndClaim(
  confirmationResult,
  otpCode,
  { deferNotify = false } = {}
) {
  if (!confirmationResult) {
    throw new Error('OTP session expired. Please request a new code.');
  }
  const cleanCode = String(otpCode || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('Please enter the 6-digit OTP sent to your phone.');
  }

  claimingInProgress = true;
  try {
    const cred = await confirmationResult.confirm(cleanCode);
    const profile = await callFunction('claimCustomerAccess', {});
    const tokenResult = await cred.user.getIdTokenResult(true);
    const claims = tokenResult.claims || {};

    if (claims.role !== 'customer' || !claims.customerId) {
      await signOut(auth);
      throw new Error('Customer portal access could not be verified for this account.');
    }

    const mappedUser = {
      uid: fbUserId(cred.user),
      role: 'customer',
      customerId: profile?.customerId || claims.customerId,
      customerName: profile?.customerName || 'Customer Account',
      name: profile?.contactPerson || profile?.customerName || 'Customer',
      phone: profile?.phone || cred.user.phoneNumber || '',
    };
    cachedProfile = mappedUser;
    clearCustomerRecaptcha();
    if (deferNotify) {
      return {
        user: mappedUser,
        commitSession: () => {
          claimingInProgress = false;
          notifyAuthSubscribers(mappedUser);
        },
      };
    }
    notifyAuthSubscribers(mappedUser);
    return { user: mappedUser };
  } catch (err) {
    claimingInProgress = false;
    cachedProfile = null;
    try {
      if (auth?.currentUser) {
        await signOut(auth);
      }
    } catch {
      // Ignore signout error during failed claim cleanup
    }
    notifyAuthSubscribers(null);
    throw new Error(
      extractFirebaseErrorMessage(err, 'Unable to verify OTP or customer portal access.')
    );
  } finally {
    if (!deferNotify) {
      claimingInProgress = false;
    }
  }
}

function fbUserId(u) {
  return u?.uid || '';
}

export async function signOutCustomer() {
  cachedProfile = null;
  clearCustomerRecaptcha();
  if (auth) {
    await signOut(auth);
  }
  notifyAuthSubscribers(null);
}

export function subscribeCustomerAuth(onUser, onAuthError) {
  if (!isFirebaseConfigured() || !auth) {
    onUser(null);
    return () => {};
  }

  authSubscribers.add(onUser);

  const unsubscribeAuth = onAuthStateChanged(
    auth,
    async (fbUser) => {
      if (claimingInProgress) {
        return;
      }

      if (!fbUser) {
        cachedProfile = null;
        onUser(null);
        return;
      }

      try {
        const tokenResult = await fbUser.getIdTokenResult(false);
        const claims = tokenResult.claims || {};

        if (claims.role && claims.role !== 'customer') {
          await signOut(auth);
          cachedProfile = null;
          onAuthError?.(
            'This account belongs to the Factory CRM. Please sign in with a registered customer mobile number.'
          );
          onUser(null);
          return;
        }

        if (claims.role !== 'customer' || !claims.customerId) {
          await signOut(auth);
          cachedProfile = null;
          onUser(null);
          return;
        }

        if (cachedProfile && cachedProfile.uid === fbUser.uid) {
          onUser(cachedProfile);
          return;
        }

        // Re-verify portalEnabled & fetch customer display metadata on session restore
        try {
          const profile = await callFunction('claimCustomerAccess', {});
          const mapped = {
            uid: fbUser.uid,
            role: 'customer',
            customerId: profile?.customerId || claims.customerId,
            customerName: profile?.customerName || 'Customer Account',
            name: profile?.contactPerson || profile?.customerName || 'Customer',
            phone: profile?.phone || fbUser.phoneNumber || '',
          };
          cachedProfile = mapped;
          onUser(mapped);
        } catch (claimErr) {
          const code = String(claimErr?.code || '');
          if (
            code.includes('permission-denied') ||
            code.includes('not-found') ||
            code.includes('unauthenticated')
          ) {
            await signOut(auth);
            cachedProfile = null;
            onAuthError?.(
              extractFirebaseErrorMessage(
                claimErr,
                'Customer portal access is disabled for your account.'
              )
            );
            onUser(null);
            return;
          }
          // Transient error fallback using verified claims
          onUser({
            uid: fbUser.uid,
            role: 'customer',
            customerId: claims.customerId,
            customerName: '',
            name: fbUser.displayName || 'Customer',
            phone: fbUser.phoneNumber || '',
          });
        }
      } catch (err) {
        onAuthError?.(extractFirebaseErrorMessage(err, 'Authentication session error.'));
        onUser(null);
      }
    },
    (err) => {
      onAuthError?.(extractFirebaseErrorMessage(err, 'Authentication listener failed.'));
      onUser(null);
    }
  );

  return () => {
    authSubscribers.delete(onUser);
    unsubscribeAuth();
  };
}

export const CUSTOMER_ORDERS_PAGE_SIZE = 200;

export function subscribeCustomerPortalData(
  customerId,
  { onOrders, onStages, onLoadingChange, onError }
) {
  if (!db || !customerId) {
    onOrders?.([]);
    onStages?.(DEFAULT_STAGES);
    onLoadingChange?.(false);
    return () => {};
  }

  let ordersLoaded = false;
  let stagesLoaded = false;
  onLoadingChange?.(true);

  const checkDone = () => {
    if (ordersLoaded && stagesLoaded) {
      onLoadingChange?.(false);
    }
  };

  const ordersQuery = query(
    collection(db, FIRESTORE_COLLECTIONS.CUSTOMER_ORDERS),
    where('customerId', '==', customerId),
    orderBy('createdAt', 'desc'),
    limit(CUSTOMER_ORDERS_PAGE_SIZE)
  );

  const stagesQuery = query(
    collection(db, FIRESTORE_COLLECTIONS.WORKFLOW_STAGES),
    orderBy('orderIndex', 'asc')
  );

  const unsubOrders = onSnapshot(
    ordersQuery,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      onOrders?.(list);
      ordersLoaded = true;
      checkDone();
    },
    (err) => {
      ordersLoaded = true;
      checkDone();
      onError?.(extractFirebaseErrorMessage(err, 'Failed to load your orders.'));
    }
  );

  const unsubStages = onSnapshot(
    stagesQuery,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      onStages?.(list.length > 0 ? list : DEFAULT_STAGES);
      stagesLoaded = true;
      checkDone();
    },
    (err) => {
      stagesLoaded = true;
      checkDone();
      onError?.(extractFirebaseErrorMessage(err, 'Failed to load production stages.'));
    }
  );

  return () => {
    unsubOrders();
    unsubStages();
  };
}

export async function fetchOlderCustomerOrders(
  customerId,
  lastCreatedAt,
  pageSize = CUSTOMER_ORDERS_PAGE_SIZE
) {
  if (!db || !customerId || !lastCreatedAt) return { items: [], hasMore: false };
  const snap = await getDocs(
    query(
      collection(db, FIRESTORE_COLLECTIONS.CUSTOMER_ORDERS),
      where('customerId', '==', customerId),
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

export async function sendCustomerMessage({ orderId, message }) {
  const cleanMessage = String(message || '').trim();
  if (!cleanMessage) {
    throw new Error('Please write a message before sending.');
  }
  return callFunction('sendCustomerMessage', {
    orderId,
    message: cleanMessage,
  });
}
