import React, { useState } from 'react';
import { Plus, Mail, Phone, MapPin, AlertCircle } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import {
  CUSTOMER_SEGMENTS,
  normalizeIndianPhoneDigits,
} from '../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';

export function CustomersView({
  customers = [],
  orders = [],
  stages = [],
  searchQuery,
  onAddCustomer,
  onUpdateCustomer,
  onSelectOrder,
  onNewOrder,
}) {
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) || null;
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [segment, setSegment] = useState('Sports Academy');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState('');

  const filtered = customers.filter((c) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.contactPerson || '').toLowerCase().includes(q) ||
      (c.city || '').toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q)
    );
  });

  const handleCreate = async (e) => {
    e?.preventDefault();
    if (saving) return;

    if (!name.trim() || !contactPerson.trim()) {
      setFormError('Organization Name and Contact Person are required.');
      return;
    }
    if (normalizeIndianPhoneDigits(phone).length !== 10) {
      setFormError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setFormError('');
    setSaving(true);
    try {
      await onAddCustomer({
        name: name.trim(),
        contactPerson: contactPerson.trim(),
        ...(email.trim() ? { email: email.trim() } : {}),
        phone: phone.trim(),
        ...(city.trim() ? { city: city.trim() } : {}),
        segment,
        portalEnabled: true,
      });
      setName('');
      setContactPerson('');
      setEmail('');
      setPhone('');
      setCity('');
      setSegment('Sports Academy');
      setCreateOpen(false);
    } catch (err) {
      setFormError(extractFirebaseErrorMessage(err, 'Unable to save customer account.'));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePortal = async () => {
    if (!selectedCustomer || !onUpdateCustomer || detailBusy) return;
    setDetailError('');
    setDetailBusy(true);
    try {
      await onUpdateCustomer(selectedCustomer.id, {
        portalEnabled: !selectedCustomer.portalEnabled,
      });
    } catch (err) {
      setDetailError(extractFirebaseErrorMessage(err, 'Unable to update portal access.'));
    } finally {
      setDetailBusy(false);
    }
  };

  const customerOrders = selectedCustomer
    ? orders.filter((o) => o.customerId === selectedCustomer.id)
    : [];

  return (
    <div className="crm-stack">
      <div className="crm-toolbar">
        <span className="ov-section-label">{filtered.length} Customers</span>
        <Button
          variant="primary"
          onClick={() => {
            setFormError('');
            setCreateOpen(true);
          }}
        >
          <Plus size={16} />
          <span>Add Customer</span>
        </Button>
      </div>

      <Card noPadding>
        {filtered.length === 0 ? (
          <div className="ui-empty">
            <div className="ui-empty__title">No customers found</div>
            <div className="ui-empty__desc">No customer records match your current search.</div>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Organization</th>
                  <th>Contact</th>
                  <th>Segment</th>
                  <th>Location</th>
                  <th>Orders</th>
                  <th>Total Units</th>
                  <th>Portal</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((cust) => {
                  const custOrders = orders.filter((o) => o.customerId === cust.id);
                  const totalUnits = custOrders.reduce((s, o) => s + (Number(o.totalQty) || 0), 0);
                  return (
                    <tr
                      key={cust.id}
                      className="ui-table__row--clickable"
                      onClick={() => {
                        setDetailError('');
                        setSelectedCustomerId(cust.id);
                      }}
                    >
                      <td style={{ fontWeight: 600 }}>{cust.name}</td>
                      <td>
                        <div>{cust.contactPerson}</div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                          {cust.email || cust.phone}
                        </div>
                      </td>
                      <td>
                        <Badge tone="neutral">{cust.segment}</Badge>
                      </td>
                      <td>{cust.city}</td>
                      <td style={{ fontWeight: 600 }}>{custOrders.length}</td>
                      <td>{totalUnits.toLocaleString()}</td>
                      <td>
                        <Badge tone={cust.portalEnabled ? 'blue' : 'neutral'}>
                          {cust.portalEnabled ? 'Enabled' : 'Disabled'}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomerId(null)}
        title={selectedCustomer?.name || 'Customer'}
        size="lg"
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 10 }}>
            {selectedCustomer && onUpdateCustomer ? (
              <Button
                variant="secondary"
                loading={detailBusy}
                disabled={detailBusy}
                onClick={handleTogglePortal}
              >
                {selectedCustomer.portalEnabled ? 'Disable Customer Portal' : 'Enable Customer Portal'}
              </Button>
            ) : (
              <span />
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              {onNewOrder && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setSelectedCustomerId(null);
                    onNewOrder();
                  }}
                >
                  <Plus size={15} />
                  <span>New Order</span>
                </Button>
              )}
              <Button variant="secondary" onClick={() => setSelectedCustomerId(null)}>
                Close
              </Button>
            </div>
          </div>
        }
      >
        {selectedCustomer && (
          <div className="crm-stack" style={{ gap: 16 }}>
            {detailError && (
              <div className="ui-alert ui-alert--error" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{detailError}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13.5, color: 'var(--color-ink-secondary)' }}>
              {selectedCustomer.email && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Mail size={15} /> {selectedCustomer.email}
                </span>
              )}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Phone size={15} /> {selectedCustomer.phone}
              </span>
              {selectedCustomer.city && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <MapPin size={15} /> {selectedCustomer.city}
                </span>
              )}
            </div>

            <div className="ui-field__label">Related Orders ({customerOrders.length})</div>
            {customerOrders.length === 0 ? (
              <div className="ui-empty" style={{ padding: '20px 12px' }}>
                <div className="ui-empty__title">No orders yet</div>
              </div>
            ) : (
              <div className="ui-table-wrap" style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Units</th>
                      <th>Stage</th>
                      <th>Due Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customerOrders.map((o) => {
                      const stg = stages.find((s) => s.id === o.stageId);
                      return (
                        <tr
                          key={o.id}
                          className="ui-table__row--clickable"
                          onClick={() => {
                            setSelectedCustomerId(null);
                            onSelectOrder(o);
                          }}
                        >
                          <td>
                            <strong style={{ color: 'var(--color-blue-primary)' }}>{o.id}</strong> — {o.title}
                          </td>
                          <td>{o.totalQty}</td>
                          <td>
                            <Badge tone="blue">{stg?.name || 'Unknown'}</Badge>
                          </td>
                          <td>{o.dueDate}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={createOpen}
        onClose={saving ? undefined : () => setCreateOpen(false)}
        title="Add Customer Account"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreate} loading={saving} disabled={saving}>
              Save Customer
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="crm-stack" style={{ gap: 14 }}>
          {formError && (
            <div className="ui-alert ui-alert--error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{formError}</span>
            </div>
          )}
          <Input
            id="cust-org"
            label="Organization Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Titan Sports Academy"
          />
          <div className="form-grid-2">
            <Input
              id="cust-contact"
              label="Contact Person"
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
            />
            <Input
              id="cust-email"
              type="email"
              label="Email (optional)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="form-grid-2">
            <Input
              id="cust-phone"
              type="tel"
              label="Mobile Number (10 digits for OTP portal)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98204 11290"
            />
            <Input
              id="cust-city"
              label="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Mumbai, MH"
            />
          </div>
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="cust-segment">
              Segment
            </label>
            <select
              id="cust-segment"
              className="ui-input ui-select"
              value={segment}
              onChange={(e) => setSegment(e.target.value)}
            >
              {CUSTOMER_SEGMENTS.map((seg) => (
                <option key={seg} value={seg}>
                  {seg}
                </option>
              ))}
            </select>
          </div>
        </form>
      </Modal>
    </div>
  );
}
