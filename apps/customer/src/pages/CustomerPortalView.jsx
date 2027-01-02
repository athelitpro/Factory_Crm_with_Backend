import React, { useState, useEffect } from 'react';
import {
  Check,
  MessageSquare,
  LogOut,
  Package,
  Calendar,
  Search,
  CircleDot,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import './CustomerPortalView.css';

function formatDispatchDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function CustomerPortalView({
  user,
  orders = [],
  stages = [],
  loading = false,
  error = '',
  onLogout,
  onSendMessage,
}) {
  // Strictly scope to ONLY this customer's own orders
  const customerOrders = orders.filter((o) => o.customerId === user.customerId);
  const accountName =
    customerOrders[0]?.customerName || user.customerName || user.name || 'Your Account';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(customerOrders[0]?.id || '');

  const [msgOpen, setMsgOpen] = useState(false);
  const [msgText, setMsgText] = useState('');
  const [msgSending, setMsgSending] = useState(false);
  const [msgError, setMsgError] = useState('');
  const [msgSent, setMsgSent] = useState(false);

  const [spot, setSpot] = useState({ x: '70vw', y: '20vh' });
  const [tilt, setTilt] = useState({ rx: '0deg', ry: '0deg' });

  const filteredOrders = customerOrders.filter((o) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      String(o.id || '').toLowerCase().includes(q) ||
      String(o.title || '').toLowerCase().includes(q) ||
      (o.items || []).some((i) => String(i.name || '').toLowerCase().includes(q))
    );
  });

  const activeOrder =
    filteredOrders.find((o) => o.id === selectedOrderId) ||
    filteredOrders[0] ||
    customerOrders[0] ||
    null;

  useEffect(() => {
    if (activeOrder && activeOrder.id !== selectedOrderId) {
      setSelectedOrderId(activeOrder.id);
    }
  }, [activeOrder, selectedOrderId]);

  const isDispatched = activeOrder?.status === 'dispatched';
  const currentIdx = activeOrder
    ? isDispatched
      ? stages.length
      : Math.max(
          0,
          stages.findIndex((s) => s.id === activeOrder.stageId)
        )
    : 0;
  const currentStage = isDispatched ? stages[stages.length - 1] : stages[currentIdx];
  const percent = isDispatched
    ? 100
    : Math.round(((currentIdx + 1) / Math.max(1, stages.length)) * 100);

  const handlePointerMove = (e) => {
    setSpot({ x: `${e.clientX}px`, y: `${e.clientY}px` });
  };

  const handleCardMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    setTilt({
      ry: `${((x - 0.5) * 6).toFixed(2)}deg`,
      rx: `${((0.5 - y) * 6).toFixed(2)}deg`,
    });
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!activeOrder || !msgText.trim() || msgSending) return;
    setMsgError('');
    setMsgSending(true);
    try {
      await onSendMessage?.({
        orderId: activeOrder.id,
        message: msgText.trim(),
      });
      setMsgSent(true);
      setMsgText('');
    } catch (err) {
      setMsgError(err?.message || 'Unable to send your message. Please try again.');
    } finally {
      setMsgSending(false);
    }
  };

  const dispatchedDateLabel = formatDispatchDate(activeOrder?.dispatchedAt);

  return (
    <div
      className="cp-root"
      style={{ '--cx': spot.x, '--cy': spot.y }}
      onPointerMove={handlePointerMove}
    >
      {/* Ambient Background */}
      <div className="cp-bg" aria-hidden="true">
        <div className="cp-par">
          <div className="cp-blob cp-b1" />
          <div className="cp-blob cp-b2" />
          <div className="cp-blob cp-b3" />
          <div className="cp-rings">
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="cp-par">
          <img className="cp-wm" src="/brand/athelitpro-mark.png?v=2" alt="" />
        </div>
        <div className="cp-dots" />
        <div className="cp-spot" />
      </div>

      <div className="cp-wrap">
        {/* Header */}
        <header className="cp-header cp-rv">
          <div className="cp-brand">
            <img className="cp-brand__mk" src="/brand/athelitpro-mark.png?v=2" alt="Athelitpro" />
            <span className="cp-brand__div" aria-hidden="true" />
            <img className="cp-brand__wd" src="/brand/athelitpro-wordmark.png" alt="Athelitpro" />
          </div>

          <div className="cp-header__actions">
            {activeOrder && <span className="cp-pill">Order {activeOrder.id}</span>}
            {onLogout && (
              <button type="button" className="cp-pill" onClick={onLogout}>
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </header>

        {error && (
          <div className="ui-alert ui-alert--error" role="alert" style={{ marginTop: 18 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {/* Multiple Order Selector */}
        <section className="cp-orders-bar cp-rv" style={{ '--i': 1 }}>
          <div className="cp-orders-bar__top">
            <span className="cp-orders-bar__label">
              Welcome, {accountName} · {customerOrders.length}{' '}
              {customerOrders.length === 1 ? 'Order' : 'Orders'}
            </span>
            {customerOrders.length > 1 && (
              <div style={{ width: 220 }}>
                <Input
                  id="portal-order-search"
                  size="sm"
                  icon={Search}
                  placeholder="Search your orders..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="cp-order-tabs" role="tablist" aria-label="Your Orders">
            {filteredOrders.map((ord) => {
              const stg = stages.find((s) => s.id === ord.stageId);
              const isSelected = activeOrder?.id === ord.id;
              const tabStatus =
                ord.status === 'dispatched' ? 'Dispatched' : stg?.name || 'In Progress';
              return (
                <button
                  key={ord.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`cp-order-tab ${isSelected ? 'cp-order-tab--active' : ''}`}
                  onClick={() => setSelectedOrderId(ord.id)}
                >
                  <span className="cp-order-tab__id">{ord.id}</span>
                  <span className="cp-order-tab__title">{ord.title}</span>
                  <span className="cp-order-tab__meta">
                    {tabStatus} · Due {ord.dueDate}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {loading && customerOrders.length === 0 ? (
          <div className="cp-panel cp-rv" style={{ marginTop: 28, textAlign: 'center' }}>
            <h3 style={{ margin: 0 }}>Loading your orders...</h3>
            <p style={{ color: 'var(--cp-mut)', marginTop: 6 }}>
              Fetching real-time production updates.
            </p>
          </div>
        ) : activeOrder ? (
          <>
            {/* Hero */}
            <section className="cp-hero">
              <div className="cp-eyebrow cp-rv" style={{ '--i': 2 }}>
                <i />
                {isDispatched ? 'ORDER DISPATCHED' : 'LIVE ORDER STATUS'}
              </div>
              <h1 className="cp-rv" style={{ '--i': 3 }}>
                {isDispatched ? (
                  <>
                    Your order has been <span className="cp-grad">dispatched.</span>
                  </>
                ) : (
                  <>
                    Your order is in <span className="cp-grad">{currentStage?.name || 'production'}.</span>
                  </>
                )}
              </h1>
              <p className="cp-hero__sub cp-rv" style={{ '--i': 4 }}>
                {activeOrder.customerNote ||
                  (isDispatched
                    ? `Order ${activeOrder.id} has completed all production stages${
                        dispatchedDateLabel ? ` on ${dispatchedDateLabel}` : ''
                      }.`
                    : `Your order ${activeOrder.id} is currently in the ${currentStage?.name || 'production'} stage.`)}
              </p>

              <div className="cp-order-specs cp-rv" style={{ '--i': 4 }}>
                {activeOrder.orderKind === 'event' && (
                  <span className="cp-spec-chip">
                    Event Order · {Number(activeOrder.teamCount) || activeOrder.teamNames?.length || 0}{' '}
                    {(Number(activeOrder.teamCount) || activeOrder.teamNames?.length || 0) === 1
                      ? 'Team'
                      : 'Teams'}
                  </span>
                )}
                <span className="cp-spec-chip">
                  <Package size={14} color="var(--cp-blue)" />
                  Quantity: {(Number(activeOrder.totalQty) || 0).toLocaleString()} (
                  {(activeOrder.items || []).map((i) => i.name).join(', ') || activeOrder.productType})
                </span>
                <span className="cp-spec-chip">
                  <Calendar size={14} color="var(--cp-blue)" />
                  {isDispatched && dispatchedDateLabel
                    ? `Dispatched: ${dispatchedDateLabel}`
                    : `Target Delivery: ${activeOrder.dueDate}`}
                </span>
              </div>
              {activeOrder.orderKind === 'event' &&
                Array.isArray(activeOrder.teamNames) &&
                activeOrder.teamNames.length > 0 && (
                  <p
                    className="cp-hero__sub cp-rv"
                    style={{ '--i': 4, fontSize: 13, marginTop: 8, opacity: 0.85 }}
                  >
                    Teams: {activeOrder.teamNames.join(' · ')}
                  </p>
                )}
            </section>

            {/* Timeline Panel */}
            <main className="cp-panel cp-rv" style={{ '--i': 5 }}>
              <ol className="cp-tl">
                {stages.map((stage, idx) => {
                  const isDone = isDispatched || idx < currentIdx;
                  const isLive = !isDispatched && idx === currentIdx;
                  const isNext = !isDispatched && idx === currentIdx + 1;
                  const stateClass = isDone ? 'done' : isLive ? 'live' : 'next';

                  return (
                    <li key={stage.id} className={`cp-step ${stateClass}`}>
                      <div className="cp-node" aria-hidden="true">
                        {isDone ? (
                          <Check size={20} />
                        ) : isLive ? (
                          <CircleDot size={20} />
                        ) : (
                          <span style={{ fontSize: 13, fontWeight: 700 }}>{idx + 1}</span>
                        )}
                      </div>

                      {isLive ? (
                        <div
                          className="cp-live-card"
                          style={{ '--rx': tilt.rx, '--ry': tilt.ry }}
                          onPointerMove={handleCardMove}
                          onPointerLeave={() => setTilt({ rx: '0deg', ry: '0deg' })}
                        >
                          <h3>
                            {stage.name} <em>In progress · {percent}%</em>
                          </h3>
                          <div className="cp-step__desc">
                            {stage.description || `Your order is currently in ${stage.name}.`}
                          </div>
                          <div
                            className="cp-bar"
                            role="progressbar"
                            aria-valuenow={percent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <span style={{ width: `${percent}%` }} />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <h3>
                            {stage.name}
                            {isDone && <em className="ok">Done</em>}
                            {isNext && <em className="wait">Up next</em>}
                          </h3>
                          <div className="cp-step__desc">
                            {stage.description ||
                              (isDone ? 'Completed' : 'Scheduled in production pipeline')}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </main>

            {/* Footer Callout */}
            <div className="cp-foot cp-rv" style={{ '--i': 6 }}>
              <div>
                <span>Questions about {activeOrder.id}?</span>
                <b>We are happy to help.</b>
              </div>
              <button
                className="cp-btn"
                type="button"
                onClick={() => {
                  setMsgSent(false);
                  setMsgError('');
                  setMsgOpen(true);
                }}
              >
                <MessageSquare size={17} />
                <span>Message us</span>
              </button>
            </div>
          </>
        ) : (
          <div className="cp-panel cp-rv" style={{ marginTop: 28, textAlign: 'center' }}>
            <h3 style={{ margin: 0 }}>
              {customerOrders.length === 0 ? 'No orders yet' : 'No orders found'}
            </h3>
            <p style={{ color: 'var(--cp-mut)', marginTop: 6 }}>
              {customerOrders.length === 0
                ? 'Orders linked to your account will appear here as soon as production begins.'
                : 'No orders match your current search.'}
            </p>
          </div>
        )}

        <div className="cp-legal cp-rv" style={{ '--i': 7 }}>
          <img src="/brand/athelitpro-wordmark.png" alt="Athelitpro" />
          <small>ORDER TRACKING · BE FEARLESS</small>
        </div>
      </div>

      <Modal
        open={msgOpen}
        onClose={() => {
          if (!msgSending) setMsgOpen(false);
        }}
        title={`Message Factory Team — ${activeOrder?.id || ''}`}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setMsgOpen(false)}
              disabled={msgSending}
            >
              Close
            </Button>
            {!msgSent && (
              <Button
                variant="primary"
                onClick={handleSendMessage}
                disabled={msgSending || !msgText.trim()}
              >
                {msgSending ? 'Sending...' : 'Send Message'}
              </Button>
            )}
          </>
        }
      >
        {msgSent ? (
          <div className="ui-alert ui-alert--success">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong>Message sent</strong>
              <p style={{ margin: '4px 0 0' }}>
                Your inquiry regarding <strong>{activeOrder?.id}</strong> has been sent to our
                production coordinator.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSendMessage} className="crm-stack" style={{ gap: 12 }}>
            {msgError && (
              <div className="ui-alert ui-alert--error" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{msgError}</span>
              </div>
            )}
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-ink-secondary)' }}>
              Send a note about delivery timing or sizing for <strong>{activeOrder?.title}</strong>.
            </p>
            <textarea
              className="ui-input ui-textarea"
              placeholder="Write your message here..."
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              disabled={msgSending}
              maxLength={2000}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}
