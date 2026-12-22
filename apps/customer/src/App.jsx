import React, { useState, useEffect } from 'react';
import { DEFAULT_STAGES } from '../../../shared/constants';
import { isFirebaseConfigured } from '../../../shared/firebase';
import {
  sendCustomerMessage,
  signOutCustomer,
  subscribeCustomerAuth,
  subscribeCustomerPortalData,
} from './services/customerFirebase';
import { CustomerLoginPage } from './pages/CustomerLoginPage';
import { CustomerPortalView } from './pages/CustomerPortalView';

export function App() {
  const [customerUser, setCustomerUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const [orders, setOrders] = useState([]);
  const [stages, setStages] = useState(DEFAULT_STAGES);
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState('');

  useEffect(() => {
    const unsubscribe = subscribeCustomerAuth(
      (user) => {
        setCustomerUser(user);
        setAuthLoading(false);
      },
      (errMessage) => {
        setAuthError(errMessage);
        setAuthLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!customerUser?.customerId) {
      setOrders([]);
      setStages(DEFAULT_STAGES);
      setPortalLoading(false);
      setPortalError('');
      return undefined;
    }

    const unsubscribe = subscribeCustomerPortalData(customerUser.customerId, {
      onOrders: setOrders,
      onStages: setStages,
      onLoadingChange: setPortalLoading,
      onError: setPortalError,
    });
    return unsubscribe;
  }, [customerUser?.customerId]);

  if (!isFirebaseConfigured()) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--color-bg-page)',
        }}
      >
        <div
          className="ui-alert ui-alert--error"
          style={{ maxWidth: 460 }}
          role="alert"
        >
          <span>
            Firebase configuration is missing. Set <code>VITE_FIREBASE_*</code> environment
            variables in <code>.env.local</code> before launching the Customer Portal.
          </span>
        </div>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--color-bg-page)',
          color: 'var(--color-ink-muted)',
          fontSize: 14,
          fontWeight: 600,
        }}
      >
        Verifying your customer portal session...
      </div>
    );
  }

  if (!customerUser) {
    return (
      <CustomerLoginPage
        initialError={authError}
        onClearError={() => setAuthError('')}
      />
    );
  }

  return (
    <CustomerPortalView
      user={customerUser}
      orders={orders}
      stages={stages}
      loading={portalLoading}
      error={portalError}
      onLogout={signOutCustomer}
      onSendMessage={sendCustomerMessage}
    />
  );
}

export default App;
