'use client';

import { DisclosureSummary } from '@/components/ui/disclosure';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Trash2,
  RefreshCw,
  ArrowUpRight,
  Building2,
  SlidersHorizontal,
} from 'lucide-react';
import { adminButtons as buttons } from '@/lib/ui/admin-buttons';
type Rules = {
  schemaVersion: 1;
  procurement?: { serviceChargeBps: number };
  shipping?: any[];
  retail?: { discounts: any[] };
};
const control =
  'h-[46px] w-full rounded-[10px] border border-input bg-background px-3 text-base text-foreground';
const label = 'grid gap-2 text-sm font-medium text-foreground';
const panel = 'rounded-2xl bg-card p-5 sm:p-7';
const services = [
  ['BUY_FROM_CHINESE_WEBSITES', 'Buy from Chinese websites'],
  ['SHIPPING_ONLY', 'Shipping only'],
  ['RETAIL_SHOP', 'Retail shop'],
];
async function api(body?: unknown) {
  const result = await fetch('/api/partner-core', {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
  });
  const payload = await result.json();
  if (!result.ok)
    throw Error(payload.error?.message || 'Could not load partner settings.');
  return payload.data;
}
function RuleEditor({
  value,
  onChange,
}: {
  value: Rules;
  onChange: (v: Rules) => void;
}) {
  const tariffs = value.shipping || [],
    discounts = value.retail?.discounts || [];
  function updateTariff(index: number, patch: any) {
    onChange({
      ...value,
      shipping: tariffs.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    });
  }
  function updateDiscount(index: number, patch: any) {
    onChange({
      ...value,
      retail: {
        discounts: discounts.map((r, i) =>
          i === index ? { ...r, ...patch } : r,
        ),
      },
    });
  }
  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-base font-semibold">Procurement fee</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Percentage of product cost. VAT on the fee follows the applicable Sure
          Imports tax settings. Leave blank to keep procurement unconfigured.
        </p>
        <label className={label + ' mt-4 max-w-xs'}>
          Service fee (%)
          <input
            className={control}
            type="number"
            min={0}
            max={100}
            step="0.01"
            value={
              value.procurement ? value.procurement.serviceChargeBps / 100 : ''
            }
            onChange={(e) => {
              const next = { ...value };
              if (e.target.value === '') delete next.procurement;
              else
                next.procurement = {
                  serviceChargeBps: Math.round(Number(e.target.value) * 100),
                };
              onChange(next);
            }}
          />
        </label>
      </section>
      <section>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">Net shipping tariffs</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Configure each Nigeria service, method and unit explicitly. No
              public-rate fallback.
            </p>
          </div>
          <button
            type="button"
            className={buttons.outline}
            onClick={() =>
              onChange({
                ...value,
                shipping: [
                  ...tariffs,
                  {
                    service: 'SHIPPING_ONLY',
                    country: 'NG',
                    method: 'NORMAL',
                    unit: 'KG',
                    currency: 'NGN',
                    amountMinor: 0,
                    enabled: true,
                  },
                ],
              })
            }
          >
            <Plus size={16} className="mr-2" />
            Add tariff
          </button>
        </div>
        {!tariffs.length && (
          <p className="mt-4 rounded-xl bg-muted p-4 text-sm text-muted-foreground">
            No live shipping rates configured.
          </p>
        )}
        {tariffs.map((r, i) => (
          <div className="mt-4 rounded-xl bg-muted/50 p-4" key={i}>
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-semibold">Tariff {i + 1}</span>
              <button
                type="button"
                className={buttons.icon}
                aria-label={'Remove tariff ' + (i + 1)}
                onClick={() =>
                  onChange({
                    ...value,
                    shipping: tariffs.filter((_, j) => j !== i),
                  })
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className={label}>
                Service
                <select
                  className={control}
                  value={r.service}
                  onChange={(e) => updateTariff(i, { service: e.target.value })}
                >
                  {services.slice(0, 2).map(([v, l]) => (
                    <option value={v} key={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className={label}>
                Country
                <select
                  className={control}
                  value={r.country}
                  onChange={(e) => updateTariff(i, { country: e.target.value })}
                >
                  <option value="NG">Nigeria</option>
                </select>
              </label>
              <label className={label}>
                Method
                <select
                  className={control}
                  value={r.method}
                  onChange={(e) => updateTariff(i, { method: e.target.value })}
                >
                  {['NORMAL', 'SPECIAL', 'EXPRESS', 'SEA'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label className={label}>
                Unit
                <select
                  className={control}
                  value={r.unit}
                  onChange={(e) => updateTariff(i, { unit: e.target.value })}
                >
                  {['KG', 'CBM', 'PHONE', 'LAPTOP'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label className={label}>
                Currency
                <select
                  className={control}
                  value={r.currency}
                  onChange={(e) =>
                    updateTariff(i, { currency: e.target.value })
                  }
                >
                  {['NGN', 'USD', 'GBP'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label className={label}>
                Rate per unit
                <input
                  type="number"
                  className={control}
                  min="0.01"
                  step="0.01"
                  required
                  value={r.amountMinor ? r.amountMinor / 100 : ''}
                  onChange={(e) =>
                    updateTariff(i, {
                      amountMinor: Math.round(Number(e.target.value) * 100),
                    })
                  }
                />
              </label>
            </div>
            <label className="mt-4 flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={r.enabled}
                onChange={(e) => updateTariff(i, { enabled: e.target.checked })}
              />
              Enabled
            </label>
          </div>
        ))}
      </section>
      <section>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">Retail net discounts</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              The business receives this discount upfront. These purchases do
              not also earn an affiliate commission.
            </p>
          </div>
          <button
            type="button"
            className={buttons.outline}
            onClick={() =>
              onChange({
                ...value,
                retail: {
                  discounts: [
                    ...discounts,
                    {
                      target: { type: 'CATEGORY', value: 'phones' },
                      currency: 'NGN',
                      discount: { type: 'FIXED', amountMinor: 0 },
                    },
                  ],
                },
              })
            }
          >
            <Plus size={16} className="mr-2" />
            Add discount
          </button>
        </div>
        {!discounts.length && (
          <p className="mt-4 rounded-xl bg-muted p-4 text-sm text-muted-foreground">
            No retail net discount configured.
          </p>
        )}
        {discounts.map((r, i) => (
          <div className="mt-4 rounded-xl bg-muted/50 p-4" key={i}>
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-semibold">Discount {i + 1}</span>
              <button
                type="button"
                className={buttons.icon}
                aria-label={'Remove discount ' + (i + 1)}
                onClick={() =>
                  onChange({
                    ...value,
                    retail: { discounts: discounts.filter((_, j) => j !== i) },
                  })
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className={label}>
                Applies to
                <select
                  className={control}
                  value={r.target.type}
                  onChange={(e) =>
                    updateDiscount(i, {
                      target:
                        e.target.value === 'ALL'
                          ? { type: 'ALL' }
                          : { type: e.target.value, value: '' },
                    })
                  }
                >
                  <option value="CATEGORY">Category</option>
                  <option value="PRODUCT">Product ID</option>
                  <option value="ALL">All products</option>
                </select>
              </label>
              {r.target.type !== 'ALL' && (
                <label className={label}>
                  {r.target.type === 'CATEGORY'
                    ? 'Exact shop category'
                    : 'Product ID'}
                  <input
                    className={control}
                    value={r.target.value}
                    maxLength={191}
                    required
                    onChange={(e) =>
                      updateDiscount(i, {
                        target: { ...r.target, value: e.target.value },
                      })
                    }
                  />
                </label>
              )}
              <label className={label}>
                Currency
                <select
                  className={control}
                  value={r.currency}
                  onChange={(e) =>
                    updateDiscount(i, { currency: e.target.value })
                  }
                >
                  <option value="NGN">NGN</option>
                </select>
              </label>
              <label className={label}>
                Discount type
                <select
                  className={control}
                  value={r.discount.type}
                  onChange={(e) =>
                    updateDiscount(i, {
                      discount:
                        e.target.value === 'FIXED'
                          ? { type: 'FIXED', amountMinor: 0 }
                          : { type: 'PERCENTAGE', basisPoints: 0 },
                    })
                  }
                >
                  <option value="FIXED">Fixed amount per unit</option>
                  <option value="PERCENTAGE">Percentage</option>
                </select>
              </label>
              <label className={label}>
                {r.discount.type === 'FIXED'
                  ? 'Amount per unit'
                  : 'Percentage (%)'}
                <input
                  className={control}
                  type="number"
                  min={0}
                  max={r.discount.type === 'PERCENTAGE' ? 99.99 : undefined}
                  step="0.01"
                  value={
                    r.discount.type === 'FIXED'
                      ? r.discount.amountMinor / 100
                      : r.discount.basisPoints / 100
                  }
                  onChange={(e) =>
                    updateDiscount(i, {
                      discount:
                        r.discount.type === 'FIXED'
                          ? {
                              type: 'FIXED',
                              amountMinor: Math.round(
                                Number(e.target.value) * 100,
                              ),
                            }
                          : {
                              type: 'PERCENTAGE',
                              basisPoints: Math.round(
                                Number(e.target.value) * 100,
                              ),
                            },
                    })
                  }
                />
              </label>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
export default function PartnerCoreWorkspace({
  canEdit = true,
  docsUrl = 'https://partner.sureimports.com/docs',
}: {
  canEdit?: boolean;
  docsUrl?: string;
}) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState('accounts'),
    [selected, setSelected] = useState<any>(null),
    [template, setTemplate] = useState<any>(null),
    [rules, setRules] = useState<Rules>({ schemaVersion: 1 }),
    [overrides, setOverrides] = useState<Rules>({ schemaVersion: 1 }),
    [events, setEvents] = useState<any[]>([]);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api());
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      await api({
        operation: 'publish-plan',
        input: {
          planKey: form.get('planKey'),
          name: form.get('name'),
          expectedRevision: template?.revision ?? 0,
          rules,
        },
      });
      setMessage(
        'Pricing revision published. Assign it to a business when its rates are agreed. Existing quotes remain unchanged.',
      );
      setTemplate(null);
      setRules({ schemaVersion: 1 });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const form = new FormData(event.currentTarget);
    const { schemaVersion, ...pricingOverrides } = overrides;
    try {
      await api({
        operation: 'update-account',
        input: {
          accountId: selected.id,
          revision: selected.revision,
          status: form.get('status'),
          pricingPlanId: form.get('pricingPlanId') || null,
          verificationReference:
            String(form.get('verificationReference') || '').trim() || null,
          enabledServices: services
            .map(([v]) => v)
            .filter((v) => form.get(v) === 'on'),
          pricingOverrides,
        },
      });
      setMessage('Business settings saved and recorded in the activity log.');
      setSelected(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function selectAccount(account: any) {
    setSelected(account);
    setOverrides({ schemaVersion: 1, ...account.pricingOverrides });
    setEvents([]);
    try {
      setEvents(
        await api({ operation: 'events', input: { accountId: account.id } }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const plans = (data?.plans || []).filter(
    (p: any) => !p.planKey.startsWith('test_'),
  );
  return (
    <div className="space-y-6 pb-10">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[.15em] text-primary">
            Business services
          </p>
          <h1 className="text-[30px] font-semibold tracking-tight">
            Partner platform
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Manage business access and agreed net pricing. Partners remain our
            customers; their own customer records stay outside Sure Imports.
          </p>
        </div>
        <div className="flex gap-3">
          <button
            className={buttons.outline}
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw
              size={16}
              className={'mr-2 ' + (loading ? 'animate-spin' : '')}
            />
            Refresh
          </button>
          <a
            className={buttons.outline}
            href={docsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            API docs
            <ArrowUpRight size={16} className="ml-2" />
          </a>
        </div>
      </header>
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive"
        >
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl bg-emerald-500/10 p-4 text-sm">
          {message}
        </div>
      )}
      {!canEdit && (
        <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">
          You have view access. An admin with edit permission can change
          business access and pricing.
        </p>
      )}
      <nav
        className="flex gap-2 border-b border-border pb-3"
        aria-label="Partner management"
      >
        <button
          className={tab === 'accounts' ? buttons.primary : buttons.ghost}
          onClick={() => {
            setTab('accounts');
            setSelected(null);
          }}
        >
          <Building2 size={16} className="mr-2" />
          Businesses
        </button>
        <button
          className={tab === 'pricing' ? buttons.primary : buttons.ghost}
          onClick={() => setTab('pricing')}
        >
          <SlidersHorizontal size={16} className="mr-2" />
          Pricing plans
        </button>
      </nav>
      {tab === 'pricing' ? (
        <>
          <section className={panel}>
            <h2 className="text-xl font-semibold">
              Published pricing revisions
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Live rates remain unapproved until you configure and publish them.
              Published revisions cannot be edited; create a new revision
              instead.
            </p>
            <div className="mt-5 space-y-3">
              {plans.length ? (
                plans.map((p: any) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-muted/50 p-4"
                    key={p.id}
                  >
                    <div>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.planKey} · Revision {p.revision} ·{' '}
                        {new Date(p.publishedAt).toLocaleDateString('en-GB')}
                      </p>
                    </div>
                    <button
                      className={buttons.outline}
                      onClick={() => {
                        setTemplate(p);
                        setRules(p.rules);
                      }}
                    >
                      Create next revision
                    </button>
                  </div>
                ))
              ) : (
                <p className="py-4 text-sm text-muted-foreground">
                  No live pricing plans published.
                </p>
              )}
            </div>
          </section>
          <form
            className={panel}
            onSubmit={publish}
            key={template?.id || 'new'}
          >
            <h2 className="text-xl font-semibold">
              {template
                ? 'New revision of ' + template.name
                : 'Create a pricing plan'}
            </h2>
            <p className="mb-6 mt-2 text-sm text-muted-foreground">
              A published plan becomes usable only when assigned to an activated
              business.
            </p>
            <div className="mb-8 grid gap-5 sm:grid-cols-2">
              <label className={label}>
                Plan name
                <input
                  className={control}
                  name="name"
                  defaultValue={template?.name || ''}
                  required
                  minLength={2}
                  maxLength={120}
                />
              </label>
              <label className={label}>
                Plan reference
                <input
                  className={control}
                  name="planKey"
                  defaultValue={template?.planKey || ''}
                  readOnly={Boolean(template)}
                  required
                  pattern="[a-z][a-z0-9_\-]{2,79}"
                  placeholder="nigeria_standard"
                />
              </label>
            </div>
            <RuleEditor value={rules} onChange={setRules} />
            <div className="mt-8 flex flex-wrap gap-3">
              <button className={buttons.primary} disabled={busy || !canEdit}>
                {busy ? 'Publishing…' : 'Publish pricing revision'}
              </button>
              {template && (
                <button
                  type="button"
                  className={buttons.outline}
                  onClick={() => {
                    setTemplate(null);
                    setRules({ schemaVersion: 1 });
                  }}
                >
                  Cancel revision
                </button>
              )}
            </div>
          </form>
        </>
      ) : selected ? (
        <form className={panel} onSubmit={update} key={selected.id}>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold">{selected.businessName}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {selected.country} · Account revision {selected.revision}
              </p>
            </div>
            <button
              type="button"
              className={buttons.outline}
              onClick={() => setSelected(null)}
            >
              Back to businesses
            </button>
          </div>
          <section className="mb-7 rounded-xl bg-muted/40 p-5">
            <h3 className="mb-4 text-base font-semibold">
              Business information
            </h3>
            <dl className="grid gap-5 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Business contact</dt>
                <dd className="mt-1 font-medium">
                  {selected.businessContact?.name}
                </dd>
                <dd className="mt-1">{selected.businessContact?.email}</dd>
                <dd>{selected.businessContact?.phone}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  Business receiving address
                </dt>
                <dd className="mt-1">
                  {Object.values(selected.receivingAddress || {})
                    .filter(Boolean)
                    .join(', ')}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Registration number</dt>
                <dd className="mt-1">
                  {selected.registrationNumber || 'Not provided'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Terms accepted</dt>
                <dd className="mt-1">
                  {selected.termsAcceptedAt
                    ? new Date(selected.termsAcceptedAt).toLocaleString('en-GB')
                    : 'Not yet accepted'}
                </dd>
              </div>
            </dl>
          </section>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className={label}>
              Account status
              <select
                className={control}
                name="status"
                defaultValue={selected.status}
              >
                {['PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className={label}>
              Approved pricing revision
              <select
                className={control}
                name="pricingPlanId"
                defaultValue={selected.pricingPlanId || ''}
              >
                <option value="">Choose a live pricing plan</option>
                {plans.map((p: any) => (
                  <option value={p.id} key={p.id}>
                    {p.name} · Revision {p.revision}
                  </option>
                ))}
              </select>
            </label>
            <label className={label + ' sm:col-span-2'}>
              Business verification reference
              <input
                name="verificationReference"
                className={control}
                defaultValue={selected.verificationReference || ''}
                maxLength={191}
              />
              <span className="text-xs font-normal text-muted-foreground">
                Reference to the verified business record. Required before
                activation.
              </span>
            </label>
          </div>
          <fieldset className="my-7">
            <legend className="mb-3 text-sm font-semibold">
              Enabled services
            </legend>
            <div className="flex flex-wrap gap-5">
              {services.map(([v, l]) => (
                <label key={v} className="flex items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    name={v}
                    defaultChecked={selected.enabledServices.includes(v)}
                  />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>
          <details className="rounded-xl bg-muted/40 p-5">
            <DisclosureSummary className="cursor-pointer text-base font-semibold">
              Business-specific pricing overrides
            </DisclosureSummary>
            <p className="mb-6 mt-3 text-sm text-muted-foreground">
              Leave fields empty to use the selected plan. Overrides match the
              same route or discount target and replace that rule only.
            </p>
            <RuleEditor value={overrides} onChange={setOverrides} />
          </details>
          <button className={buttons.primary + ' mt-7'} disabled={busy}>
            {busy ? 'Saving…' : 'Save business access & pricing'}
          </button>
          {events.length > 0 && (
            <section className="mt-9 border-t border-border pt-6">
              <h3 className="text-base font-semibold">Recent activity</h3>
              {events.map((e) => (
                <div
                  className="flex flex-wrap justify-between gap-3 border-b border-border py-3 text-sm"
                  key={e.id}
                >
                  <span>
                    {e.eventType} · {e.environment}
                  </span>
                  <span className="text-muted-foreground">
                    {new Date(e.createdAt).toLocaleString('en-GB')}
                  </span>
                </div>
              ))}
            </section>
          )}
        </form>
      ) : (
        <section className={panel}>
          <h2 className="text-xl font-semibold">Business accounts</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Review verification, assign an agreed pricing revision and enable
            live access.
          </p>
          <div className="mt-6">
            {data?.accounts?.length ? (
              data.accounts.map((a: any) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-4 border-b border-border py-5"
                  key={a.id}
                >
                  <div>
                    <p className="font-semibold">{a.businessName}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {a.country} · {a.status} · Joined{' '}
                      {new Date(a.createdAt).toLocaleDateString('en-GB')}
                    </p>
                  </div>
                  <button
                    className={buttons.outline}
                    onClick={() => void selectAccount(a)}
                  >
                    Review business
                  </button>
                </div>
              ))
            ) : (
              <div className="py-12 text-center">
                <Building2 size={30} className="mx-auto mb-4 text-primary" />
                <h3 className="text-base font-semibold">
                  {loading
                    ? 'Loading businesses…'
                    : 'Ready for new partner businesses'}
                </h3>
                <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                  New business registrations appear here for verification and pricing approval.
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
