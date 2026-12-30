'use client';

import { DisclosureSummary } from '@/components/ui/disclosure';
import { useEffect, useRef, useState } from 'react';
type Contact = {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
};
type Job = {
  id: string;
  leg: string;
  status: string;
  reference: string;
  input: { customer: Contact; weightKg: number; valueMinor: number };
  route?: {
    fromName: string;
    fromPhone: string;
    fromAddress: string;
    toName: string;
    toPhone: string;
    toAddress: string;
  } | null;
  quoteTotalMinor: number | null;
  quoteExpiresAt: string | null;
  trackingId: string | null;
  providerStatus: string | null;
  lastError: string | null;
};
type Data = {
  jobs: Job[];
  customer: Partial<Contact>;
  revision: number;
  bookingEnabled: boolean;
  canFinance: boolean;
};
const button = 'si-button si-button-default si-button-outline',
  primary = 'si-button si-button-default si-button-primary';
const money = (n: number) =>
  '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
const states: Record<string, string> = {
  QUOTE_QUEUED: 'Quote requested',
  QUOTING: 'Fetching quote',
  QUOTED: 'Quote ready',
  BOOK_QUEUED: 'Booking authorised · awaiting confirmation',
  BOOKING: 'Confirming with Fez',
  UNCERTAIN: 'Booking outcome needs reconciliation',
  BOOKED: 'Booking confirmed',
  FAILED: 'Action paused · review required',
  CANCELLED: 'Unbooked request cancelled',
};
export default function FezWarrantyPanel({
  claimId,
  stage,
  canEdit,
  revision,
  onRefresh,
}: {
  claimId: string;
  stage: string;
  canEdit: boolean;
  revision: number;
  onRefresh: () => Promise<void>;
}) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [contact, setContact] = useState<Contact>({
      name: '',
      phone: '',
      email: '',
      address: '',
      city: '',
      state: '',
    }),
    [leg, setLeg] = useState(
      stage === 'QUALITY_CHECK' ? 'REDELIVERY' : 'PICKUP',
    ),
    [weight, setWeight] = useState(''),
    [value, setValue] = useState(''),
    [authorise, setAuthorise] = useState(false),
    [noFees, setNoFees] = useState(false);
  const initialised = useRef(false),
    lastStatuses = useRef(''),
    key = useRef('');
  const endpoint = '/api/warranty/claims/' + claimId + '/fez';
  async function request(body?: Record<string, unknown>) {
    const r = await fetch(endpoint, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const d = await r.json();
    if (!r.ok) throw Error(d.error || 'Unable to load Fez request.');
    return d;
  }
  async function load() {
    const d = await request();
    setData(d);
    if (!initialised.current) {
      setContact((c) => ({ ...c, ...d.customer }));
      initialised.current = true;
    }
    const signature = d.jobs
      .map((j: Job) => j.id + ':' + j.status + ':' + j.providerStatus)
      .join('|');
    if (lastStatuses.current && signature !== lastStatuses.current)
      await onRefresh();
    lastStatuses.current = signature;
    return d;
  }
  useEffect(() => {
    let active = true;
    void load().catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [claimId]);
  useEffect(() => {
    if (stage === 'QUALITY_CHECK') setLeg('REDELIVERY');
  }, [stage]);
  const pending = data?.jobs.some((j) =>
    ['QUOTE_QUEUED', 'QUOTING', 'BOOK_QUEUED', 'BOOKING'].includes(j.status),
  );
  useEffect(() => {
    if (!pending) return;
    let polls = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (++polls > 24) {
        clearInterval(timer);
        return;
      }
      void load().catch((e) => setError(e.message));
    }, 5000);
    return () => clearInterval(timer);
  }, [pending]);
  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError('');
    try {
      await request({ action, revision, ...extra });
      setAuthorise(false);
      if (action === 'cancel') key.current = '';
      await load();
      await onRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const active = data?.jobs.find(
    (j) => j.leg === leg && j.status !== 'CANCELLED',
  );
  return (
    <section className="wc-fez-panel">
      <h4>Fez collection &amp; redelivery</h4>
      <p className="wc-small">
        Quotes do not create shipments. A finance-authorised booking uses the
        Sure Imports Fez account after customer costs are settled.
      </p>
      {error && (
        <p role="alert" className="wc-notice wc-error">
          {error}
        </p>
      )}
      {!data ? (
        <p>Loading Fez requests…</p>
      ) : (
        <>
          {!data.bookingEnabled && (
            <p className="wc-notice">
              Live shipment creation is disabled. You can review quotes; no
              carrier booking can be submitted.
            </p>
          )}
          <div className="wc-actions">
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => {
                void load().catch((e) => setError(e.message));
              }}
            >
              Refresh Fez status
            </button>
          </div>
          {data.jobs.map((j) => (
            <article key={j.id} className="wc-fez-job">
              <p>
                <strong>
                  {j.leg === 'PICKUP'
                    ? 'Customer collection'
                    : 'Customer redelivery'}
                </strong>{' '}
                · {states[j.status] || j.status}
              </p>
              <p className="wc-small">Reference: {j.reference}</p>
              {j.quoteTotalMinor != null && (
                <p>
                  <strong>Fez carrier total: {money(j.quoteTotalMinor)}</strong>
                </p>
              )}
              {j.quoteExpiresAt && j.status === 'QUOTED' && (
                <p className="wc-small">
                  Review by{' '}
                  {new Date(j.quoteExpiresAt).toLocaleString('en-NG', {
                    timeZone: 'Africa/Lagos',
                  })}{' '}
                  WAT. The carrier price is checked again before booking.
                </p>
              )}
              <details>
                <DisclosureSummary>Review route, contacts &amp; parcel</DisclosureSummary>
                {j.route && (
                  <>
                    <p>
                      <strong>From:</strong> {j.route.fromName} ·{' '}
                      {j.route.fromPhone}
                      <br />
                      {j.route.fromAddress}
                    </p>
                    <p>
                      <strong>To:</strong> {j.route.toName} · {j.route.toPhone}
                      <br />
                      {j.route.toAddress}
                    </p>
                  </>
                )}
                {!j.route && (
                  <>
                    <p>
                      {j.input.customer.name} · {j.input.customer.phone}
                    </p>
                    <p>
                      {j.input.customer.address}, {j.input.customer.city},{' '}
                      {j.input.customer.state}
                    </p>
                  </>
                )}
                <p>
                  {j.input.weightKg} kg billable packed weight · declared value{' '}
                  {money(j.input.valueMinor)}
                </p>
              </details>
              {j.trackingId && (
                <p>
                  Fez tracking: <strong>{j.trackingId}</strong> ·{' '}
                  {j.providerStatus || 'Awaiting carrier update'}
                </p>
              )}
              {j.lastError && (
                <p className="wc-notice">
                  {j.status === 'UNCERTAIN'
                    ? 'Check the existing carrier reference before taking any further action. A retry will search for this shipment; it will not place another booking.'
                    : j.lastError === 'FEZ_PRICE_INCREASED_REVIEW_REQUIRED'
                      ? 'The carrier price increased. Review a new quote and customer costs before authorising a new request.'
                      : 'The carrier action did not complete. Review the details and reconcile with Fez before proceeding.'}
                </p>
              )}
              {j.status === 'QUOTED' && (
                <>
                  <label className="wc-check">
                    <input
                      type="checkbox"
                      checked={authorise}
                      onChange={(e) => setAuthorise(e.target.checked)}
                    />
                    I confirm these addresses and parcel details, that the
                    agreed customer costs cover this leg, and authorise the Sure
                    Imports Fez account charge up to{' '}
                    {money(j.quoteTotalMinor || 0)}.
                  </label>
                  <label className="wc-check">
                    <input
                      type="checkbox"
                      checked={noFees}
                      onChange={(e) => setNoFees(e.target.checked)}
                    />
                    No customer fees are due for this return (otherwise the
                    latest accepted and paid/waived quote must apply).
                  </label>
                  <button
                    type="button"
                    className={primary}
                    disabled={
                      busy ||
                      !canEdit ||
                      !data.canFinance ||
                      !data.bookingEnabled ||
                      !authorise ||
                      !j.quoteExpiresAt ||
                      new Date(j.quoteExpiresAt) < new Date()
                    }
                    onClick={() =>
                      void act('book', {
                        jobId: j.id,
                        authoriseCharge: true,
                        noFees,
                        authorizedTotalMinor: j.quoteTotalMinor,
                      })
                    }
                  >
                    Authorise &amp; book with Fez
                  </button>
                </>
              )}
              {['UNCERTAIN', 'BOOKED'].includes(j.status) && (
                <button
                  type="button"
                  className={button}
                  disabled={busy || !canEdit}
                  onClick={() => void act('reconcile', { jobId: j.id })}
                >
                  Reconcile existing shipment
                </button>
              )}
              {['QUOTE_QUEUED', 'QUOTED', 'FAILED', 'BOOK_QUEUED'].includes(
                j.status,
              ) && (
                <button
                  type="button"
                  className={button}
                  disabled={busy || !canEdit}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Cancel this unbooked request? This does not cancel a shipment already held by Fez.',
                      )
                    )
                      void act('cancel', { jobId: j.id });
                  }}
                >
                  Cancel unbooked request
                </button>
              )}
            </article>
          ))}
          {!active && (
            <details open>
              <DisclosureSummary>Request a carrier quote</DisclosureSummary>
              <form
                className="wc-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
                    setError(
                      'Enter a declared NGN value with up to two decimal places.',
                    );
                    return;
                  }
                  if (!key.current) key.current = crypto.randomUUID();
                  void act('quote', {
                    requestKey: key.current,
                    leg,
                    customer: contact,
                    weightKg: Number(weight),
                    valueMinor: Math.round(Number(value) * 100),
                  });
                }}
              >
                <fieldset
                  disabled={
                    busy ||
                    !canEdit ||
                    !['APPROVED', 'QUALITY_CHECK'].includes(stage)
                  }
                >
                  <label>
                    Shipment leg
                    <select
                      value={leg}
                      onChange={(e) => {
                        key.current = '';
                        setLeg(e.target.value);
                      }}
                    >
                      <option value="PICKUP">
                        Customer → Nigerian returns hub
                      </option>
                      <option value="REDELIVERY">Returns hub → customer</option>
                    </select>
                  </label>
                  {(Object.keys(contact) as Array<keyof Contact>).map(
                    (field) => (
                      <label key={field}>
                        {
                          {
                            name: 'Customer contact name',
                            phone: 'Customer phone',
                            email: 'Customer email',
                            address: 'Customer street address / landmark',
                            city: 'Customer city',
                            state: 'Customer state (Fez spelling)',
                          }[field]
                        }
                        <input
                          required
                          maxLength={
                            field === 'address'
                              ? 1000
                              : field === 'email'
                                ? 254
                                : field === 'name'
                                  ? 200
                                  : 100
                          }
                          type={
                            field === 'email'
                              ? 'email'
                              : field === 'phone'
                                ? 'tel'
                                : 'text'
                          }
                          value={contact[field]}
                          onChange={(e) => {
                            key.current = '';
                            setContact({ ...contact, [field]: e.target.value });
                          }}
                        />
                      </label>
                    ),
                  )}
                  <label>
                    Confirmed billable packed weight · whole kg
                    <input
                      required
                      type="number"
                      min="1"
                      max="1000"
                      step="1"
                      value={weight}
                      onChange={(e) => {
                        key.current = '';
                        setWeight(e.target.value);
                      }}
                    />
                  </label>
                  <label>
                    Confirmed declared device value · NGN
                    <input
                      required
                      inputMode="decimal"
                      value={value}
                      onChange={(e) => {
                        key.current = '';
                        setValue(e.target.value);
                      }}
                    />
                  </label>
                  <p className="wc-small">
                    Use confirmed packaging weight and declared value.
                    Battery-risk returns require a carrier-assisted manual
                    booking.
                  </p>
                  <button className={button} disabled={busy} type="submit">
                    Request Fez quote
                  </button>
                </fieldset>
              </form>
            </details>
          )}
        </>
      )}
    </section>
  );
}
