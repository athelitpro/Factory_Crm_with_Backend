import React, { useState, useRef, useEffect } from 'react';
import {
  Users,
  ShieldCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Box,
  Layers,
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import {
  sendFactoryPasswordReset,
  signInFactoryUser,
} from '../services/firebaseRepository';
import './LoginPage.css';

export function LoginPage({ onLogin, externalError = '' }) {
  const [roleTab, setRoleTab] = useState('admin'); // 'staff' | 'admin'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStatus, setForgotStatus] = useState(''); // '' | 'sending' | 'sent' | 'error'
  const [forgotErrorMsg, setForgotErrorMsg] = useState('');
  const [focusedField, setFocusedField] = useState('');

  const pageRef = useRef(null);
  const cardRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    if (externalError) {
      setError(externalError);
    }
  }, [externalError]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleMouseMove = (e) => {
    const pageEl = pageRef.current;
    if (!pageEl) return;
    const { clientX, clientY } = e;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const rect = pageEl.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((clientY - rect.top) / rect.height - 0.5) * 2;
      pageEl.style.setProperty('--mx', `${clientX}px`);
      pageEl.style.setProperty('--my', `${clientY}px`);
      pageEl.style.setProperty('--px', nx.toFixed(3));
      pageEl.style.setProperty('--py', ny.toFixed(3));

      const cardEl = cardRef.current;
      if (cardEl) {
        const cRect = cardEl.getBoundingClientRect();
        const cx = (clientX - cRect.left) / cRect.width;
        const cy = (clientY - cRect.top) / cRect.height;
        const inside = cx >= -0.15 && cx <= 1.15 && cy >= -0.15 && cy <= 1.15;
        if (inside) {
          const rx = ((0.5 - cy) * 3.5).toFixed(2);
          const ry = ((cx - 0.5) * 4.2).toFixed(2);
          cardEl.style.setProperty('--card-rx', `${rx}deg`);
          cardEl.style.setProperty('--card-ry', `${ry}deg`);
          cardEl.style.setProperty('--card-gx', `${Math.round(cx * 100)}%`);
          cardEl.style.setProperty('--card-gy', `${Math.round(cy * 100)}%`);
        } else {
          cardEl.style.setProperty('--card-rx', '0deg');
          cardEl.style.setProperty('--card-ry', '0deg');
        }
      }
    });
  };

  const handleMouseLeave = () => {
    if (cardRef.current) {
      cardRef.current.style.setProperty('--card-rx', '0deg');
      cardElReset();
    }
  };

  function cardElReset() {
    if (cardRef.current) {
      cardRef.current.style.setProperty('--card-ry', '0deg');
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const nextErrors = {};
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextErrors.email = 'Please enter a valid work email address.';
    }
    if (!password) {
      nextErrors.password = 'Please enter your password.';
    } else if (password.length < 6) {
      nextErrors.password = 'Password must be at least 6 characters.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);
    try {
      const signedInUser = await signInFactoryUser({
        email: cleanEmail,
        password,
        expectedRole: roleTab,
        rememberMe,
      });
      onLogin?.(signedInUser);
    } catch (err) {
      setError(err?.message || 'Unable to sign in. Please verify your email and password.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    const clean = forgotEmail.trim();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setForgotStatus('error');
      setForgotErrorMsg('Please enter a valid email address.');
      return;
    }
    setForgotStatus('sending');
    setForgotErrorMsg('');
    try {
      await sendFactoryPasswordReset(clean);
      setForgotStatus('sent');
    } catch (err) {
      setForgotStatus('error');
      setForgotErrorMsg(err?.message || 'Unable to send password reset email.');
    }
  };

  return (
    <div
      ref={pageRef}
      className="login-page"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Subtle architectural dot grid + animated aurora mesh + cursor-reactive spotlight */}
      <div className="login-grid-bg" aria-hidden="true" />
      <div className="login-aurora" aria-hidden="true">
        <span className="login-aurora__blob login-aurora__blob--1" />
        <span className="login-aurora__blob login-aurora__blob--2" />
        <span className="login-aurora__blob login-aurora__blob--3" />
      </div>
      <div className="login-beam-field" aria-hidden="true">
        <span className="login-beam login-beam--1" />
        <span className="login-beam login-beam--2" />
        <span className="login-beam login-beam--3" />
      </div>
      <div className="login-spotlight" aria-hidden="true" />
      {/* Larger, flowing blue corner wave accents */}
      <svg className="login-page__corner login-page__corner--tl" viewBox="0 0 640 520" fill="none" aria-hidden="true">
        <path
          className="wave-layer-1"
          d="M-40 -40 L520 -40 C440 70 365 95 270 165 C175 235 125 350 -40 420 Z"
          fill="url(#tlGrad)"
          opacity="0.82"
        />
        <path
          className="wave-layer-2"
          d="M-40 -40 L390 -40 C320 55 255 82 180 142 C105 202 65 290 -40 340 Z"
          fill="url(#tlGrad2)"
          opacity="0.65"
        />
        <defs>
          <linearGradient id="tlGrad" x1="0" y1="0" x2="480" y2="400" gradientUnits="userSpaceOnUse">
            <stop stopColor="#2563EB" stopOpacity="0.34" />
            <stop offset="1" stopColor="#60A5FA" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="tlGrad2" x1="0" y1="0" x2="360" y2="320" gradientUnits="userSpaceOnUse">
            <stop stopColor="#0B5ED7" stopOpacity="0.52" />
            <stop offset="1" stopColor="#3B82F6" stopOpacity="0.09" />
          </linearGradient>
        </defs>
      </svg>

      <svg className="login-page__corner login-page__corner--br" viewBox="0 0 660 540" fill="none" aria-hidden="true">
        <path
          className="wave-layer-3"
          d="M700 580 L140 580 C225 460 305 425 405 345 C505 265 565 155 700 85 Z"
          fill="url(#brGrad)"
          opacity="0.85"
        />
        <path
          className="wave-layer-4"
          d="M700 580 L280 580 C345 480 415 445 490 380 C565 315 615 225 700 175 Z"
          fill="url(#brGrad2)"
          opacity="0.68"
        />
        <defs>
          <linearGradient id="brGrad" x1="700" y1="580" x2="180" y2="110" gradientUnits="userSpaceOnUse">
            <stop stopColor="#0B5ED7" stopOpacity="0.42" />
            <stop offset="1" stopColor="#93C5FD" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="brGrad2" x1="700" y1="580" x2="320" y2="200" gradientUnits="userSpaceOnUse">
            <stop stopColor="#0B5ED7" stopOpacity="0.62" />
            <stop offset="1" stopColor="#3B82F6" stopOpacity="0.1" />
          </linearGradient>
        </defs>
      </svg>

      {/* Slow randomly drifting light-blue orbs on the left and right edges */}
      <div className="login-orbs" aria-hidden="true">
        <span className="login-orb login-orb--1" />
        <span className="login-orb login-orb--2" />
        <span className="login-orb login-orb--3" />
        <span className="login-orb login-orb--4" />
        <span className="login-orb login-orb--5" />
        <span className="login-orb login-orb--6" />
        <span className="login-orb login-orb--7" />
        <span className="login-orb login-orb--8" />
      </div>

      <div className="login-layout">
        {/* Left Hero Column */}
        <section className="login-hero" aria-label="AthleitPRO Overview">
          <div className="login-hero__brand">
            <div className="login-hero__brand-row">
              <BrandLogo variant="horizontal" size="lg" />
              <span className="login-brand-tag">BE FEARLESS</span>
            </div>
            <div className="login-hero__brand-meta">
              <span className="login-hero__brand-sub">AthleitPRO Factory CRM System</span>
              <span className="login-live-pill">
                <span className="login-live-pill__dot" aria-hidden="true" />
                <span>Live Floor Operations</span>
              </span>
            </div>
          </div>

          <h1 className="login-hero__title">
            A Complete{' '}
            <span className="login-hero__accent">Production &amp; Order Management</span> System
          </h1>

          <p className="login-hero__sub">
            Streamline orders, production, and dispatch for your uniform manufacturing factory.
          </p>

          <div className="login-hero__features">
            <div className="login-feat">
              <span className="login-feat__icon" aria-hidden="true">
                <Box size={21} />
              </span>
              <strong>Order Tracking</strong>
              <span>From booking to dispatch</span>
            </div>
            <div className="login-feat">
              <span className="login-feat__icon" aria-hidden="true">
                <Layers size={21} />
              </span>
              <strong>Production Flow</strong>
              <span>Customisable stages</span>
            </div>
            <div className="login-feat">
              <span className="login-feat__icon" aria-hidden="true">
                <Users size={21} />
              </span>
              <strong>Role-Based Access</strong>
              <span>Admin &amp; Staff</span>
            </div>
          </div>
        </section>

        {/* Right Auth Card Column */}
        <main className="login-shell">
          <div className="role-pill-wrap" role="tablist" aria-label="Factory Login Role">
            <span
              className="role-pill-glide"
              aria-hidden="true"
              style={{
                transform: roleTab === 'admin' ? 'translateX(100%)' : 'translateX(0%)',
              }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'staff'}
              className={`role-pill-btn ${roleTab === 'staff' ? 'role-pill-btn--active' : ''}`}
              onClick={() => {
                setRoleTab('staff');
                setError('');
              }}
            >
              <Users size={16} />
              <span>Staff Login</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'admin'}
              className={`role-pill-btn ${roleTab === 'admin' ? 'role-pill-btn--active' : ''}`}
              onClick={() => {
                setRoleTab('admin');
                setError('');
              }}
            >
              <ShieldCheck size={16} />
              <span>Admin Login</span>
            </button>
          </div>

          <div ref={cardRef} className="login-card">
            <div className="login-card__sheen" aria-hidden="true" />
            <div className="login-brand">
              <BrandLogo variant="lockup" size="lg" />
              <div className="login-divider-title">Factory CRM System</div>
            </div>

            <form className="login-form" onSubmit={handleSubmit} noValidate>
              {error && (
                <div className="ui-alert ui-alert--error" role="alert">
                  <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}

              <div
                className={`login-field ${
                  focusedField === 'email' ? 'login-field--focused' : ''
                } ${email ? 'login-field--filled' : ''}`}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField('')}
              >
                <Input
                  id="login-email"
                  type="email"
                  icon={Mail}
                  placeholder="Work Email Address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  error={fieldErrors.email}
                  autoComplete="email"
                  trailing={
                    email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? (
                      <span className="login-field__check" aria-hidden="true">
                        <CheckCircle2 size={15} />
                      </span>
                    ) : null
                  }
                />
                <span className="login-field__sweep" aria-hidden="true" />
              </div>

              <div
                className={`login-field ${
                  focusedField === 'password' ? 'login-field--focused' : ''
                } ${password ? 'login-field--filled' : ''}`}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField('')}
              >
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  icon={Lock}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  error={fieldErrors.password}
                  autoComplete="current-password"
                  trailing={
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {password.length >= 6 && (
                        <span className="login-field__check" aria-hidden="true">
                          <CheckCircle2 size={15} />
                        </span>
                      )}
                      <button
                        type="button"
                        className="ui-icon-btn"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  }
                />
                <span className="login-field__sweep" aria-hidden="true" />
              </div>

              <div className="login-options-row">
                <label className="login-remember">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>

                <button
                  type="button"
                  className="login-forgot-btn"
                  onClick={() => {
                    setForgotEmail(email.trim());
                    setForgotStatus('');
                    setForgotErrorMsg('');
                    setForgotOpen(true);
                  }}
                >
                  Forgot Password?
                </button>
              </div>

              <div className="login-submit-wrap">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={loading}
                  className="login-submit-btn"
                >
                  <span className="login-btn-sheen" aria-hidden="true" />
                  <span>{loading ? 'Signing in...' : 'Login to Workspace'}</span>
                  {!loading && <ArrowRight size={17} className="login-arrow" />}
                </Button>
              </div>
            </form>
          </div>
        </main>
      </div>

      {/* Ultra-detailed architectural garment factory illustration anchored flush to bottom-left */}
      <div className="login-hero__factory" aria-hidden="true">
        <svg viewBox="0 0 660 240" fill="none" className="login-factory-svg" preserveAspectRatio="xMinYMax meet">
          <defs>
            <linearGradient id="facLeftWall" x1="0" y1="30" x2="148" y2="202" gradientUnits="userSpaceOnUse">
              <stop stopColor="#B8D1F4" stopOpacity="0.96" />
              <stop offset="1" stopColor="#DCE9FB" stopOpacity="0.9" />
            </linearGradient>
            <linearGradient id="facFrontWall" x1="145" y1="24" x2="625" y2="190" gradientUnits="userSpaceOnUse">
              <stop stopColor="#EFF5FE" stopOpacity="0.98" />
              <stop offset="0.72" stopColor="#F7FAFF" stopOpacity="0.88" />
              <stop offset="1" stopColor="#FFFFFF" stopOpacity="0.16" />
            </linearGradient>
            <linearGradient id="facShutter" x1="180" y1="114" x2="180" y2="198" gradientUnits="userSpaceOnUse">
              <stop stopColor="#6591DA" stopOpacity="0.9" />
              <stop offset="0.22" stopColor="#8DB3EB" stopOpacity="0.84" />
              <stop offset="1" stopColor="#C3DAF8" stopOpacity="0.75" />
            </linearGradient>
            <linearGradient id="facShutterSoft" x1="420" y1="142" x2="420" y2="190" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94B7EA" stopOpacity="0.68" />
              <stop offset="1" stopColor="#DCE9FB" stopOpacity="0.38" />
            </linearGradient>
            <linearGradient id="facGlass" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#77A3E4" stopOpacity="0.8" />
              <stop offset="1" stopColor="#C4DBF8" stopOpacity="0.45" />
            </linearGradient>
            <linearGradient id="facApron" x1="0" y1="196" x2="0" y2="240" gradientUnits="userSpaceOnUse">
              <stop stopColor="#C9DDF8" stopOpacity="0.7" />
              <stop offset="1" stopColor="#EEF4FD" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="facSconce" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#93C5FD" stopOpacity="0.42" />
              <stop offset="1" stopColor="#93C5FD" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="facLogoBlue" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#487AD7" />
              <stop offset="1" stopColor="#7EA9EB" />
            </linearGradient>
          </defs>

          <polygon points="0,200 645,186 660,240 0,240" fill="url(#facApron)" />
          <line x1="0" y1="202" x2="635" y2="187" stroke="#96B8E9" strokeWidth="1.2" strokeOpacity="0.65" />
          <line x1="0" y1="215" x2="565" y2="196" stroke="#B5CEF3" strokeWidth="0.9" strokeOpacity="0.45" />
          <line x1="120" y1="202" x2="88" y2="236" stroke="#B5CEF3" strokeWidth="0.8" strokeOpacity="0.35" />
          <line x1="275" y1="197" x2="255" y2="230" stroke="#B5CEF3" strokeWidth="0.8" strokeOpacity="0.35" />
          <line x1="425" y1="192" x2="412" y2="222" stroke="#B5CEF3" strokeWidth="0.8" strokeOpacity="0.3" />

          <polygon points="246,32 276,37 276,47 246,42" fill="#AECAF2" fillOpacity="0.65" />
          <polygon points="354,50 388,56 388,65 354,59" fill="#BBD3F5" fillOpacity="0.58" />
          <polygon points="452,66 480,71 480,79 452,74" fill="#C7DCF8" fillOpacity="0.5" />

          <polygon points="0,62 146,24 146,200 0,200" fill="url(#facLeftWall)" />
          <polygon
            points="0,98 108,76 108,125 0,138"
            fill="url(#facGlass)"
            stroke="#7EA6E3"
            strokeWidth="1"
            strokeOpacity="0.7"
          />
          <line x1="36" y1="91" x2="36" y2="134" stroke="#DCE9FB" strokeWidth="1" strokeOpacity="0.7" />
          <line x1="72" y1="84" x2="72" y2="129" stroke="#DCE9FB" strokeWidth="1.1" strokeOpacity="0.75" />
          <polygon points="10,101 32,96 16,133 0,135" fill="#FFFFFF" fillOpacity="0.24" />
          <polygon points="0,188 146,188 146,200 0,200" fill="#A6C4EE" fillOpacity="0.48" />

          <polygon points="146,24 590,100 590,187 146,200" fill="url(#facFrontWall)" />
          <polygon points="146,188 590,178 590,187 146,200" fill="#D5E5FA" fillOpacity="0.55" />

          <polygon points="0,58 146,19 594,97 594,102 146,26 0,64" fill="#A9C7F1" fillOpacity="0.82" />
          <polyline points="0,59 146,20 594,98" stroke="#739EE0" strokeWidth="1.5" strokeOpacity="0.82" />
          <line x1="146" y1="24" x2="146" y2="200" stroke="#85ACE7" strokeWidth="1.6" strokeOpacity="0.78" />

          {[160, 174, 286, 298, 412, 504].map((sx, idx) => {
            const t = (sx - 146) / (590 - 146);
            const yTop = 24 + t * (100 - 24);
            const yBot = 200 + t * (187 - 200);
            return (
              <line key={idx} x1={sx} y1={yTop} x2={sx} y2={yBot} stroke="#C1D7F5" strokeWidth="0.85" strokeOpacity="0.58" />
            );
          })}

          <polygon points="178,108 184,108 190,138 172,138" fill="url(#facSconce)" />
          <polygon points="268,112 274,112 279,140 263,140" fill="url(#facSconce)" />

          <g transform="translate(208, 49) scale(0.98)">
            <path d="M24 0 L8 42 L17 38 L24 20 L31 36 L41 33 Z" fill="url(#facLogoBlue)" opacity="0.92" />
            <path d="M15 28 L46 11 L32 23 L40 24 L12 39 Z" fill="#0B5ED7" opacity="0.82" />
          </g>
          <polygon points="212,101 244,103 244,110 212,108" fill="#88AEE7" fillOpacity="0.55" rx="1" />

          <polygon points="175,112 280,118 280,121 175,115" fill="#719BDF" fillOpacity="0.7" />
          <polygon points="177,115 278,121 278,196 177,198" fill="#7CA3DF" fillOpacity="0.34" />
          <polygon
            points="180,118 274,124 274,196 180,198"
            fill="url(#facShutter)"
            stroke="#6591DA"
            strokeWidth="1"
            strokeOpacity="0.78"
          />
          <polygon points="180,118 274,124 274,130 180,125" fill="#507CC7" fillOpacity="0.34" />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
            <line
              key={i}
              x1="180"
              y1={126 + i * 6.4}
              x2="274"
              y2={131 + i * 5.9}
              stroke="#5580C9"
              strokeWidth="0.75"
              strokeOpacity="0.48"
            />
          ))}
          <rect x="169" y="176" width="4" height="22" rx="1.5" fill="#5D87CE" fillOpacity="0.7" />
          <rect x="280" y="175" width="4" height="21" rx="1.5" fill="#5D87CE" fillOpacity="0.7" />

          <polygon
            points="306,104 420,116 420,144 306,137"
            fill="url(#facGlass)"
            stroke="#7FA7E5"
            strokeWidth="0.95"
            strokeOpacity="0.72"
          />
          {[325, 344, 363, 382, 401].map((mx, idx) => {
            const t = (mx - 306) / (420 - 306);
            const yTop = 104 + t * (116 - 104);
            const yBot = 137 + t * (144 - 137);
            return (
              <line key={idx} x1={mx} y1={yTop} x2={mx} y2={yBot} stroke="#E8F1FD" strokeWidth="0.9" strokeOpacity="0.78" />
            );
          })}
          <polygon points="312,106 326,107 318,136 308,135" fill="#FFFFFF" fillOpacity="0.28" />
          <polygon points="368,112 380,113 372,140 364,139" fill="#FFFFFF" fillOpacity="0.22" />

          <polygon points="352,160 366,160 366,193 352,194" fill="#A0C0EC" fillOpacity="0.68" stroke="#7FA7E5" strokeWidth="0.75" />
          <polygon points="388,162 400,162 400,192 388,193" fill="#B1CCF2" fillOpacity="0.58" stroke="#89AFE7" strokeWidth="0.75" />

          <polygon
            points="426,117 582,133 582,150 426,144"
            fill="url(#facGlass)"
            stroke="#94B7EA"
            strokeWidth="0.8"
            strokeOpacity="0.58"
          />
          {[452, 478, 504, 530, 556].map((mx, idx) => {
            const t = (mx - 426) / (582 - 426);
            const yTop = 117 + t * (133 - 117);
            const yBot = 144 + t * (150 - 144);
            return (
              <line key={idx} x1={mx} y1={yTop} x2={mx} y2={yBot} stroke="#EDF4FE" strokeWidth="0.8" strokeOpacity="0.65" />
            );
          })}

          <polygon points="430,151 470,153 470,189 430,190" fill="url(#facShutterSoft)" stroke="#95B8EB" strokeWidth="0.7" />
          <polygon points="478,154 514,156 514,188 478,189" fill="url(#facShutterSoft)" stroke="#A3C2EE" strokeWidth="0.65" />
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line x1="430" y1={157 + i * 6.4} x2="470" y2={159 + i * 6} stroke="#84ABE5" strokeWidth="0.6" strokeOpacity="0.4" />
              <line x1="478" y1={160 + i * 5.6} x2="514" y2={162 + i * 5.2} stroke="#90B5EA" strokeWidth="0.6" strokeOpacity="0.35" />
            </g>
          ))}

          <g fill="#789FD6" fillOpacity="0.56">
            <ellipse cx="20" cy="196" rx="16" ry="9" />
            <ellipse cx="44" cy="193" rx="20" ry="12.5" />
            <ellipse cx="70" cy="197" rx="15" ry="8" />
            <ellipse cx="106" cy="195" rx="18" ry="10.5" />
            <ellipse cx="128" cy="198" rx="14" ry="7" />
          </g>
          <g fill="#95B8EA" fillOpacity="0.58">
            <ellipse cx="154" cy="198" rx="11" ry="6" />
            <ellipse cx="298" cy="195" rx="12" ry="6.5" />
            <ellipse cx="318" cy="194" rx="15" ry="8" />
            <ellipse cx="336" cy="195" rx="10" ry="5.5" />
            <ellipse cx="416" cy="192" rx="9" ry="4.5" />
            <ellipse cx="526" cy="189" rx="8" ry="4" />
          </g>
        </svg>
      </div>

      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Reset Password"
        footer={
          <>
            <Button variant="secondary" onClick={() => setForgotOpen(false)}>
              Close
            </Button>
            {forgotStatus !== 'sent' && (
              <Button
                variant="primary"
                loading={forgotStatus === 'sending'}
                onClick={handleForgotSubmit}
              >
                Send Reset Link
              </Button>
            )}
          </>
        }
      >
        {forgotStatus === 'sent' ? (
          <div className="ui-alert ui-alert--success">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong>Password reset email sent</strong>
              <p style={{ margin: '4px 0 0' }}>
                If an account exists for <strong>{forgotEmail}</strong>, a password reset link has
                been sent to that inbox.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleForgotSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-ink-secondary)' }}>
              Enter your registered work email address and we will send you a password reset link.
            </p>
            <Input
              id="forgot-email"
              type="email"
              label="Email Address"
              icon={Mail}
              placeholder="you@athelitpro.com"
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              error={forgotStatus === 'error' ? forgotErrorMsg : ''}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}
