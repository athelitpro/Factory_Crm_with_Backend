import React, { useState, useEffect } from 'react';
import { Phone, KeyRound, ArrowRight, AlertCircle, RotateCcw } from 'lucide-react';
import {
  formatIndianPhoneDisplay,
  normalizeIndianPhoneDigits,
} from '../../../../shared/constants';
import {
  clearCustomerRecaptcha,
  sendCustomerOtp,
  verifyCustomerOtpAndClaim,
} from '../services/customerFirebase';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

const RESEND_COOLDOWN_SECONDS = 30;

export function CustomerLoginPage({ initialError = '', onClearError }) {
  const [mobile, setMobile] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [displayPhone, setDisplayPhone] = useState('');
  const [confirmationResult, setConfirmationResult] = useState(null);
  const [otpCode, setOtpCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    return () => {
      clearCustomerRecaptcha();
    };
  }, []);

  const clearErrors = () => {
    setError('');
    onClearError?.();
  };

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    clearErrors();
    const digits = normalizeIndianPhoneDigits(mobile);
    if (digits.length !== 10) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setSendingOtp(true);
    try {
      const result = await sendCustomerOtp(digits, 'customer-recaptcha-container');
      setConfirmationResult(result.confirmationResult);
      setDisplayPhone(result.displayPhone || formatIndianPhoneDisplay(digits));
      setOtpSent(true);
      setOtpCode('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setError(err?.message || 'Unable to send verification code. Please try again.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    clearErrors();

    const cleanOtp = String(otpCode || '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit OTP received via SMS.');
      return;
    }

    setVerifyingOtp(true);
    try {
      await verifyCustomerOtpAndClaim(confirmationResult, cleanOtp);
    } catch (err) {
      setError(err?.message || 'Unable to verify OTP. Please try again.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleChangeNumber = () => {
    clearErrors();
    clearCustomerRecaptcha();
    setOtpSent(false);
    setConfirmationResult(null);
    setOtpCode('');
    setResendCooldown(0);
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--color-bg-page)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 440,
          background: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 24,
          padding: 28,
          boxShadow: 'var(--shadow-elevated)',
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <BrandLogo variant="horizontal" size="sm" />
          <h1
            style={{
              margin: '8px 0 0',
              fontSize: 22,
              fontWeight: 800,
              color: 'var(--color-ink-primary)',
            }}
          >
            Customer Order Portal
          </h1>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-ink-muted)' }}>
            Track your live production progress using your registered mobile number.
          </p>
        </div>

        {error && (
          <div className="ui-alert ui-alert--error" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <div id="customer-recaptcha-container" />

        {!otpSent ? (
          <form onSubmit={handleRequestOtp} className="crm-stack" style={{ gap: 14 }}>
            <Input
              id="cp-mobile"
              type="tel"
              label="Registered Mobile Number"
              icon={Phone}
              placeholder="+91 98204 11290"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              disabled={sendingOtp}
              autoComplete="tel"
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              disabled={sendingOtp}
            >
              <span>{sendingOtp ? 'Sending OTP...' : 'Send OTP'}</span>
              <ArrowRight size={16} />
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="crm-stack" style={{ gap: 14 }}>
            <div className="ui-alert ui-alert--info">
              <span>
                Verification code sent to <strong>{displayPhone}</strong>. Enter the 6-digit SMS
                OTP below.
              </span>
            </div>
            <Input
              id="cp-otp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              label="6-Digit OTP"
              icon={KeyRound}
              placeholder="Enter 6-digit OTP"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={verifyingOtp || sendingOtp}
              autoComplete="one-time-code"
            />
            <div style={{ display: 'flex', gap: 10 }}>
              <Button
                type="button"
                variant="secondary"
                onClick={handleChangeNumber}
                disabled={verifyingOtp || sendingOtp}
              >
                Change Number
              </Button>
              <Button
                type="submit"
                variant="primary"
                fullWidth
                disabled={verifyingOtp || sendingOtp}
              >
                <span>{verifyingOtp ? 'Verifying...' : 'Verify & View Orders'}</span>
              </Button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => handleRequestOtp()}
                disabled={resendCooldown > 0 || sendingOtp || verifyingOtp}
              >
                <RotateCcw size={13} />
                <span>
                  {resendCooldown > 0
                    ? `Resend OTP in ${resendCooldown}s`
                    : sendingOtp
                    ? 'Resending...'
                    : 'Resend OTP'}
                </span>
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
