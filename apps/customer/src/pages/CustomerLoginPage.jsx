import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Package,
  Layers,
  MessageSquare,
} from 'lucide-react';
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
import './CustomerLoginPage.css';

const RESEND_COOLDOWN_SECONDS = 30;

export function CustomerLoginPage({ initialError = '', onClearError }) {
  const [mobile, setMobile] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpDeliveryState, setOtpDeliveryState] = useState('idle'); // 'idle' | 'sending' | 'sent' | 'error'
  const [displayPhone, setDisplayPhone] = useState('');
  const [confirmationResult, setConfirmationResult] = useState(null);
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [verifiedPartyName, setVerifiedPartyName] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState('');

  const otpRefs = useRef([]);
  const welcomeTimerRef = useRef(null);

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
      if (welcomeTimerRef.current) clearTimeout(welcomeTimerRef.current);
    };
  }, []);

  const clearErrors = () => {
    setError('');
    onClearError?.();
  };

  const handleMobileChange = (e) => {
    const cleaned = normalizeIndianPhoneDigits(e.target.value);
    setMobile(cleaned.slice(0, 10));
  };

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    clearErrors();
    const digits = normalizeIndianPhoneDigits(mobile);
    if (digits.length !== 10) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    const formatted = formatIndianPhoneDisplay(digits);
    setDisplayPhone(formatted);
    setOtpSent(true);
    setOtpDeliveryState('sending');
    setOtpDigits(['', '', '', '', '', '']);
    setVerifiedPartyName('');
    setConfirmationResult(null);

    setTimeout(() => otpRefs.current[0]?.focus(), 60);

    try {
      const result = await sendCustomerOtp(digits, 'customer-recaptcha-container');
      setConfirmationResult(result.confirmationResult);
      setDisplayPhone(result.displayPhone || formatted);
      setOtpDeliveryState('sent');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setOtpDeliveryState('error');
      setOtpSent(false);
      setError(err?.message || 'Unable to send verification code. Please try again.');
    }
  };

  const submitOtpCode = async (cleanOtp) => {
    if (verifyingOtp || verifiedPartyName) return;
    if (!confirmationResult) {
      setError('Still sending OTP to your phone. Please wait a moment and try again.');
      return;
    }
    clearErrors();
    setVerifyingOtp(true);
    try {
      const { user, commitSession } = await verifyCustomerOtpAndClaim(
        confirmationResult,
        cleanOtp,
        { deferNotify: true }
      );
      const party = user?.customerName || user?.name || 'Valued Partner';
      setVerifiedPartyName(party);
      welcomeTimerRef.current = setTimeout(() => {
        commitSession?.();
      }, 1350);
    } catch (err) {
      setError(err?.message || 'Unable to verify OTP. Please try again.');
      setVerifyingOtp(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const cleanOtp = otpDigits.join('');
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit OTP received via SMS.');
      return;
    }
    await submitOtpCode(cleanOtp);
  };

  const handleOtpBoxChange = (idx, rawVal) => {
    if (verifyingOtp || verifiedPartyName) return;
    const onlyDigits = String(rawVal || '').replace(/\D/g, '');
    if (!onlyDigits) {
      const next = [...otpDigits];
      next[idx] = '';
      setOtpDigits(next);
      return;
    }

    // Handle paste of multiple digits
    if (onlyDigits.length > 1) {
      const chars = onlyDigits.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      chars.forEach((c, i) => {
        next[i] = c;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(5, chars.length - 1);
      otpRefs.current[focusIdx]?.focus();
      if (chars.length === 6 && confirmationResult) {
        submitOtpCode(next.join(''));
      }
      return;
    }

    const next = [...otpDigits];
    next[idx] = onlyDigits[0];
    setOtpDigits(next);
    if (idx < 5) {
      otpRefs.current[idx + 1]?.focus();
    } else if (next.every((d) => d !== '') && confirmationResult) {
      submitOtpCode(next.join(''));
    }
  };

  const handleOtpKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    }
  };

  const handleChangeNumber = () => {
    if (welcomeTimerRef.current) clearTimeout(welcomeTimerRef.current);
    clearErrors();
    clearCustomerRecaptcha();
    setOtpSent(false);
    setOtpDeliveryState('idle');
    setConfirmationResult(null);
    setOtpDigits(['', '', '', '', '', '']);
    setVerifiedPartyName('');
    setResendCooldown(0);
    setVerifyingOtp(false);
  };

  const isSending = otpDeliveryState === 'sending';
  const isVerified = Boolean(verifiedPartyName);

  return (
    <div className="cp-login-root">
      <div className="cp-login-card">
        <div className="cp-login-hero">
          <BrandLogo variant="horizontal" size="sm" />
          <h1 className="cp-login-title">
            Customer Order <span className="cp-login-title__accent">Portal</span>
          </h1>
          <p className="cp-login-sub">
            Track your live production progress using your registered Indian mobile number.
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
          <form onSubmit={handleRequestOtp} className="cp-login-form">
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="cp-mobile">
                Registered Mobile Number
              </label>
              <div className="cp-phone-group">
                <span className="cp-phone-prefix" aria-hidden="true">
                  <span>🇮🇳</span>
                  <span>+91</span>
                </span>
                <input
                  id="cp-mobile"
                  type="tel"
                  inputMode="numeric"
                  className="cp-phone-input"
                  placeholder="98204 11290"
                  value={mobile}
                  onChange={handleMobileChange}
                  maxLength={10}
                  autoComplete="tel-national"
                />
              </div>
            </div>
            <Button type="submit" variant="primary" size="lg" fullWidth>
              <span>Send OTP</span>
              <ArrowRight size={16} />
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="cp-login-form">
            {!isVerified && (isSending || otpDeliveryState === 'sent') && (
              <div
                className={`cp-status-pill ${
                  isSending ? 'cp-status-pill--sending' : 'cp-status-pill--sent'
                }`}
                role="status"
              >
                {isSending ? (
                  <>
                    <Loader2 size={16} className="animate-spin" style={{ flexShrink: 0 }} />
                    <span>
                      Sending OTP to <strong>{displayPhone}</strong>... You can type the code below
                      as soon as it arrives.
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                    <span>
                      OTP sent successfully to <strong>{displayPhone}</strong>. Enter the 6-digit
                      code below.
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="ui-field">
              <label className="ui-field__label">6-Digit Verification Code</label>
              <div className="cp-otp-grid" role="group" aria-label="6-digit OTP">
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    aria-label={`OTP digit ${idx + 1}`}
                    className={`cp-otp-box ${digit ? 'cp-otp-box--filled' : ''} ${
                      isVerified ? 'cp-otp-box--verified' : ''
                    }`}
                    style={isVerified ? { animationDelay: `${idx * 55}ms` } : undefined}
                    value={digit}
                    onChange={(e) => handleOtpBoxChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    disabled={verifyingOtp || isVerified}
                  />
                ))}
              </div>
            </div>

            {isVerified ? (
              <div className="cp-welcome-box" role="status">
                <div className="cp-welcome-icon">
                  <ShieldCheck size={28} />
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, color: '#065f46' }}>
                  Verified Successfully!
                </div>
                <div style={{ fontSize: 14, color: 'var(--color-ink-secondary)', fontWeight: 600 }}>
                  Welcome, <span style={{ color: 'var(--color-blue-primary)' }}>{verifiedPartyName}</span>!
                  Loading your live orders...
                </div>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 10 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleChangeNumber}
                    disabled={verifyingOtp}
                  >
                    Change Number
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    fullWidth
                    disabled={verifyingOtp || isSending || otpDigits.some((d) => !d)}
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
                    disabled={resendCooldown > 0 || isSending || verifyingOtp}
                  >
                    <RotateCcw size={13} />
                    <span>
                      {resendCooldown > 0
                        ? `Resend OTP in ${resendCooldown}s`
                        : isSending
                        ? 'Sending...'
                        : 'Resend OTP'}
                    </span>
                  </Button>
                </div>
              </>
            )}
          </form>
        )}

        <div className="cp-login-features" aria-label="Portal features">
          <div className="cp-login-feature">
            <Package size={15} />
            <span>Track Orders</span>
          </div>
          <div className="cp-login-feature">
            <Layers size={15} />
            <span>Production Updates</span>
          </div>
          <div className="cp-login-feature">
            <MessageSquare size={15} />
            <span>Direct Support</span>
          </div>
        </div>
      </div>
    </div>
  );
}
