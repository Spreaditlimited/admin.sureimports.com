'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Users,
  Lightbulb,
  PackageCheck,
  ArrowLeft,
  Plus,
  ArrowUpRight,
  Check,
  ShieldCheck,
  ImagePlus,
  Clock,
  ShoppingBag,
} from 'lucide-react';
import { Button } from '@/components/group-buy/AdminControls';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/group-buy/AdminControls';
import { adminButtons as buttons } from '@/lib/ui/admin-buttons';
import { money, stageLabels, campaignStages } from '@/lib/group-buy/policy';
import { AdminSearchInput } from '@/components/search/AdminSearchInput';
import styles from './group-buy.module.css';
type Any = Record<string, any>;
async function api(body: unknown) {
  const r = await fetch('/api/group-buy', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    d = await r.json();
  if (!r.ok) throw Error(d.error || 'Unable to save.');
  return d.data;
}
const customerOrigin =
  process.env.NODE_ENV === 'production'
    ? 'https://www.sureimports.com'
    : 'http://localhost:3034';
const date = (v: string) =>
  new Date(v).toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
export default function Workspace() {
  const [data, setData] = useState<Any | null>(null),
    [detail, setDetail] = useState<Any | null>(null),
    [tab, setTab] = useState('campaigns'),
    [query, setQuery] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [editor, setEditor] = useState<Any | null>(null),
    [action, setAction] = useState<Any | null>(null);
  const load = useCallback(async (id?: string, page = 1) => {
    const r = await fetch(
        '/api/group-buy' + (id ? '?id=' + id + '&page=' + page : ''),
        {
          cache: 'no-store',
        },
      ),
      d = await r.json();
    if (!r.ok) throw Error(d.error || 'Unable to load Group Buy.');
    if (id) setDetail(d);
    else setData(d);
  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  async function execute(body: Any) {
    setBusy(true);
    setError('');
    try {
      const result = await api(body);
      setAction(null);
      setNotice(
        body.action === 'invite'
          ? `${result.queued} eligible invitations queued. Existing exclusions are preserved.`
          : 'Changes saved.',
      );
      await load();
      if (detail) await load(detail.campaign.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <main className={styles.workspace}>
        <h1>Group Buy</h1>
        <p className="mt-3 text-muted-foreground">
          {error || 'Loading campaigns and ideas…'}
        </p>
        {error && (
          <button
            className={buttons.outline}
            onClick={() => load().catch((e) => setError(e.message))}
          >
            Try again
          </button>
        )}
      </main>
    );
  const c = detail?.campaign,
    canEdit = data.canEdit;
  return (
    <main className={styles.workspace}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>
            SHARED DEMAND. ONE WELL-MANAGED PURCHASE.
          </p>
          <h1>{c ? c.title : 'Group Buy'}</h1>
          <p>
            {c
              ? 'Manage the shared batch while keeping each customer’s purchase separate.'
              : 'Turn reseller demand into fully costed bulk purchases. The supplier MOQ sets the group target; each reseller buys in 50-unit lots.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {c ? (
            <button className={buttons.outline} onClick={() => setDetail(null)}>
              <ArrowLeft size={16} /> All campaigns
            </button>
          ) : (
            <>
              <a
                className={buttons.outline}
                target="_blank"
                rel="noopener noreferrer"
                href={customerOrigin + '/group-buy'}
              >
                View customer page <ArrowUpRight size={16} />
              </a>
              {canEdit && (
                <button
                  className={buttons.primary}
                  onClick={() => setEditor({})}
                >
                  <Plus size={16} /> Create campaign
                </button>
              )}
            </>
          )}
        </div>
      </header>
      {error && (
        <div role="alert" className={styles.error}>
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className={styles.notice}>
          {notice}
        </div>
      )}
      {!c ? (
        <>
          <div className={styles.metrics}>
            {[
              [
                Users,
                'Open campaigns',
                data.campaigns.filter((c: Any) => c.status === 'OPEN').length,
              ],
              [
                ShoppingBag,
                'Paid units',
                data.campaigns.reduce(
                  (n: number, c: Any) => n + Number(c.paidQuantity),
                  0,
                ),
              ],
              [
                Lightbulb,
                'Ideas to review',
                data.ideas.filter((s: Any) => s.status === 'PENDING').length,
              ],
            ].map(([Icon, label, value]: any) => (
              <section key={label}>
                <Icon size={20} />
                <p>{label}</p>
                <strong>{Number(value).toLocaleString()}</strong>
              </section>
            ))}
          </div>
          <section className={styles.controls}>
            <nav aria-label="Group Buy management">
              <button
                aria-current={tab === 'campaigns' ? 'page' : undefined}
                onClick={() => setTab('campaigns')}
              >
                Campaigns
              </button>
              <button
                aria-current={tab === 'ideas' ? 'page' : undefined}
                onClick={() => setTab('ideas')}
              >
                Product ideas <span>{data.ideas.length}</span>
              </button>
            </nav>
            <div className="flex items-center gap-3">
              <span className={styles.badge}>
                {data.settings?.enabled ? 'Purchases open' : 'Purchases paused'}
              </span>
              {canEdit && (
                <button
                  className={buttons.compact}
                  onClick={() =>
                    setAction({ kind: 'settings', title: 'Group Buy settings' })
                  }
                >
                  Settings
                </button>
              )}
            </div>
          </section>
          <div className={styles.toolbar}>
            <h2>
              {tab === 'ideas'
                ? 'A board full of possibilities'
                : 'Your campaigns'}
            </h2>
            <AdminSearchInput
              aria-label="Search Group Buy"
              placeholder="Search by product name"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              showAction={false}
            />
          </div>
          {tab === 'ideas' ? (
            <div className={styles.ideas}>
              {data.ideas
                .filter((s: Any) =>
                  s.title.toLowerCase().includes(query.toLowerCase()),
                )
                .map((s: Any) => (
                  <article className={styles.idea} key={s.id}>
                    <div>
                      <span className={styles.badge}>
                        {s.status === 'PENDING'
                          ? 'Needs review'
                          : s.status === 'VISIBLE'
                            ? 'On the board'
                            : s.status === 'SELECTED'
                              ? 'Selected'
                              : 'Hidden'}
                      </span>
                      <h3>{s.title}</h3>
                      <p>{s.description}</p>
                      <a
                        className="text-sm text-primary underline"
                        href={s.productUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open supplier link
                      </a>
                      <p className="mt-3 text-xs">
                        {Number(s.supporters)} people interested ·{' '}
                        {Number(s.interestedQuantity)} potential units · not
                        paid commitments
                      </p>
                    </div>
                    {canEdit && (
                      <div className={styles.actions}>
                        {s.status === 'PENDING' && (
                          <button
                            className={buttons.outline}
                            disabled={busy}
                            onClick={() =>
                              execute({
                                action: 'moderate',
                                id: s.id,
                                status: 'VISIBLE',
                                note: '',
                              })
                            }
                          >
                            Show on board
                          </button>
                        )}
                        {s.status !== 'SELECTED' && (
                          <button
                            className={buttons.ghost}
                            disabled={busy}
                            onClick={() =>
                              execute({
                                action: 'moderate',
                                id: s.id,
                                status:
                                  s.status === 'HIDDEN' ? 'VISIBLE' : 'HIDDEN',
                                note: '',
                              })
                            }
                          >
                            {s.status === 'HIDDEN'
                              ? 'Show on board'
                              : 'Hide idea'}
                          </button>
                        )}
                        <button
                          className={buttons.primary}
                          onClick={() =>
                            setEditor({
                              title: s.title,
                              summary: s.description.slice(0, 300),
                              supplierUrl: s.productUrl,
                              imageUrl: s.imageUrl || '',
                              suggestionId: s.id,
                            })
                          }
                        >
                          Build a campaign
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              {!data.ideas.length && (
                <Empty
                  title="Your customers’ next idea starts here."
                  text="Suggestions arrive here for review. You choose which ideas reach the board and which become campaigns."
                />
              )}
            </div>
          ) : (
            <div className={styles.campaigns}>
              {data.campaigns
                .filter((c: Any) =>
                  c.title.toLowerCase().includes(query.toLowerCase()),
                )
                .map((c: Any) => (
                  <button
                    key={c.id}
                    className={styles.campaign}
                    onClick={() => load(c.id).catch((e) => setError(e.message))}
                  >
                    <img src={c.imageUrl} alt="" />
                    <div>
                      <span className={styles.badge}>
                        {stageLabels[c.status]}
                      </span>
                      <h3>{c.title}</h3>
                      <p>
                        {c.status === 'SOURCING' || c.unitPriceMinor == null ? (
                          'Working out best deals · no payments yet'
                        ) : (
                          <>
                            {money(c.unitPriceMinor)} / unit · closes{' '}
                            {date(c.closesAt)}
                          </>
                        )}
                      </p>
                      <div className={styles.progress}>
                        <i
                          style={{
                            width:
                              Math.min(
                                100,
                                (100 * Number(c.paidQuantity)) /
                                  c.minimumQuantity,
                              ) + '%',
                          }}
                        />
                      </div>
                      <p>
                        {c.status === 'SOURCING' ? (
                          `${Number(c.supporters || 0)} interested · ${Number(c.interestedQuantity || 0)} potential units`
                        ) : (
                          <>
                            {Number(c.paidQuantity)} / {c.minimumQuantity} units
                            paid · {Number(c.participants)} participants
                          </>
                        )}
                      </p>
                    </div>
                    <ArrowUpRight size={20} />
                  </button>
                ))}
              {!data.campaigns.length && (
                <Empty
                  title="Your first shared buy starts here."
                  text="Choose a product, confirm the supplier and complete cost, then invite customers to buy together."
                />
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <section className={styles.batchSummary}>
            <img src={c.imageUrl} alt={c.title} />
            <div>
              <span className={styles.badge}>{stageLabels[c.status]}</span>
              <h2>
                {c.status === 'SOURCING' || c.unitPriceMinor == null ? (
                  'Working out best deals'
                ) : (
                  <>
                    {money(c.unitPriceMinor)}{' '}
                    <small>
                      per unit · shipping and clearing to Lagos included
                    </small>
                  </>
                )}
              </h2>
              <p>
                {c.status === 'SOURCING' ? (
                  `Proposed supplier MOQ: ${c.minimumQuantity.toLocaleString()} units · reseller lots of 50`
                ) : (
                  <>
                    {Number(c.paidQuantity)} of {c.minimumQuantity} units paid ·{' '}
                    {Number(c.participants)} participants · up to{' '}
                    {c.maximumQuantity} units
                  </>
                )}
              </p>
              <p>
                {c.status === 'SOURCING' || c.unitPriceMinor == null ? (
                  `${Number(c.supporters || 0)} interested · ${Number(c.interestedQuantity || 0)} potential units · price and dates unconfirmed`
                ) : (
                  <>
                    Closes {date(c.closesAt)} WAT ·{' '}
                    {c.shippingMethod.toLowerCase()} freight
                  </>
                )}
              </p>
              <div className={styles.actions}>
                {c.publishedAt && (
                  <a
                    className={buttons.outline}
                    href={customerOrigin + '/group-buy/' + c.slug}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View campaign <ArrowUpRight size={15} />
                  </a>
                )}
                {canEdit && (
                  <>
                    {['DRAFT', 'SOURCING'].includes(c.status) && (
                      <>
                        <button
                          className={buttons.outline}
                          onClick={() => setEditor(c)}
                        >
                          {c.status === 'SOURCING'
                            ? 'Update product & quote'
                            : 'Edit draft'}
                        </button>
                        {(c.status === 'DRAFT' || c.unitPriceMinor != null) && (
                          <button
                            className={buttons.primary}
                            onClick={() =>
                              setAction({
                                kind: 'publish',
                                title:
                                  c.unitPriceMinor == null
                                    ? 'Collect interest while we confirm the deal'
                                    : 'Open this campaign for orders',
                              })
                            }
                          >
                            {c.unitPriceMinor == null
                              ? 'Publish for interest'
                              : 'Open for orders'}
                          </button>
                        )}
                      </>
                    )}
                    {c.status === 'OPEN' && (
                      <button
                        className={buttons.primary}
                        onClick={() =>
                          setAction({
                            kind: 'invite',
                            title: 'Invite Sure Imports customers',
                          })
                        }
                      >
                        Invite customers
                      </button>
                    )}
                    {(campaignStages as readonly string[]).includes(c.status) &&
                      c.status !== 'COMPLETE' && (
                        <button
                          className={buttons.primary}
                          onClick={() =>
                            setAction({
                              kind: 'advance',
                              title: 'Move the batch forward',
                            })
                          }
                        >
                          {c.status === 'LOCKED'
                            ? 'Start purchasing'
                            : 'Update progress'}
                        </button>
                      )}
                    <button
                      className={buttons.outline}
                      onClick={() =>
                        setAction({
                          kind: 'assign',
                          title: 'Assign a responsible admin',
                        })
                      }
                    >
                      Assign admin
                    </button>
                    <button
                      className={buttons.ghost}
                      onClick={() =>
                        setAction({
                          kind: 'issue',
                          title: 'Record or resolve an issue',
                        })
                      }
                    >
                      {c.issueNote ? 'Resolve issue' : 'Record an issue'}
                    </button>
                    {['DRAFT', 'SOURCING', 'OPEN', 'LOCKED'].includes(
                      c.status,
                    ) &&
                      data.canRefund && (
                        <button
                          className={buttons.ghost}
                          onClick={() =>
                            setAction({
                              kind: 'cancel',
                              title: 'Cancel this campaign',
                            })
                          }
                        >
                          Cancel campaign
                        </button>
                      )}
                  </>
                )}
              </div>
              {c.issueNote && <p className={styles.error}>{c.issueNote}</p>}
            </div>
          </section>
          <div className={styles.journey}>
            {c.status === 'SOURCING' ? (
              <>
                <span data-active>Working out best deals</span>
                <span>Confirm supplier quote</span>
                <span>Open paid orders</span>
              </>
            ) : (
              campaignStages.map((stage) => (
                <span key={stage} data-active={c.status === stage}>
                  {stageLabels[stage]}
                </span>
              ))
            )}
          </div>
          <div className={styles.twoColumns}>
            <section className={styles.panel}>
              <h2>Supplier & costing</h2>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">
                {c.costingNotes}
              </p>
              <a
                className="mt-3 inline-block text-sm text-primary underline"
                target="_blank"
                rel="noopener noreferrer"
                href={c.supplierUrl}
              >
                Supplier page
              </a>
              <p className="mt-4 text-xs text-muted-foreground">
                {c.quoteValidUntil ? (
                  <>
                    Quote valid until {date(c.quoteValidUntil)} WAT.{' '}
                    {c.status === 'SOURCING'
                      ? 'This quote remains private until paid orders open.'
                      : 'Pricing and specifications are locked for paid orders.'}
                  </>
                ) : (
                  'Fresh supplier quote pending. No price or delivery dates have been committed.'
                )}
              </p>
            </section>
            <section className={styles.panel}>
              <h2>Customer promise</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">
                {c.status === 'SOURCING'
                  ? 'Customers can register interest only. The full unit price to Lagos, exact options and order dates will be confirmed before payment is enabled.'
                  : 'One payment includes the products, shipping and clearing to our Lagos office. Onward delivery is quoted separately. A missed target creates full refund entitlements.'}
              </p>
              <p className="mt-3 text-sm text-muted-foreground">
                {c.status === 'SOURCING' || !c.arrivalFrom || !c.arrivalTo ? (
                  'Arrival window: to be confirmed with the supplier and carrier.'
                ) : (
                  <>
                    Estimated arrival: {String(c.arrivalFrom).slice(0, 10)}–
                    {String(c.arrivalTo).slice(0, 10)}
                  </>
                )}
              </p>
            </section>
          </div>
          <section className={styles.panel}>
            <div className={styles.toolbar}>
              <div>
                <h2>Customer purchases</h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {detail.allocations?.map((a: Any) => (
                    <span key={a.variant} className={styles.badge}>
                      {a.variant} · {Number(a.quantity)} units
                    </span>
                  ))}
                </div>
                <p>
                  Page {detail.page || 1} of {detail.pages || 1} ·{' '}
                  {Number(c.totalOrders)} purchase records
                </p>
                <p>
                  Each payment appears once. Reservation quantities are not
                  included in the paid target.
                </p>
              </div>
            </div>
            <div className="space-y-3">
              {detail.orders.map((p: Any) => (
                <div key={p.id} className={styles.purchase}>
                  <div>
                    <strong>
                      {p.userFirstname} {p.userLastname}
                    </strong>
                    <p>{p.userEmail}</p>
                    <p>
                      {p.quantity} × {p.variant} · {money(p.amountMinor)}
                    </p>
                    <small className="break-all">{p.reference}</small>
                  </div>
                  <div>
                    <span className={styles.badge}>
                      {p.status.replaceAll('_', ' ').toLowerCase()}
                    </span>
                    {p.paidAt && (
                      <a
                        className="mt-3 block text-sm text-primary underline"
                        target="_blank"
                        rel="noopener noreferrer"
                        href={'/dashboard/group-buy/receipt/' + p.id}
                      >
                        Receipt
                      </a>
                    )}
                    {canEdit && p.status === 'READY' && (
                      <button
                        className={'mt-3 ' + buttons.outline}
                        onClick={() =>
                          setAction({
                            kind: 'fulfil',
                            title: 'Confirm product handover',
                            purchaseId: p.id,
                          })
                        }
                      >
                        Record handover
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {detail.pages > 1 && (
                <div className={styles.actions}>
                  <button
                    className={buttons.outline}
                    disabled={detail.page <= 1}
                    onClick={() =>
                      load(c.id, detail.page - 1).catch((e) =>
                        setError(e.message),
                      )
                    }
                  >
                    Previous
                  </button>
                  <button
                    className={buttons.outline}
                    disabled={detail.page >= detail.pages}
                    onClick={() =>
                      load(c.id, detail.page + 1).catch((e) =>
                        setError(e.message),
                      )
                    }
                  >
                    Next
                  </button>
                </div>
              )}
              {!detail.orders.length && (
                <p className="py-5 text-sm text-muted-foreground">
                  No one has started a purchase yet.
                </p>
              )}
            </div>
          </section>
          <section className={styles.panel}>
            <h2>Batch activity</h2>
            <div className="mt-5 divide-y">
              {detail.events.map((e: Any) => (
                <div
                  className="flex flex-wrap justify-between gap-3 py-3 text-sm"
                  key={e.id}
                >
                  <span>
                    {e.kind.replaceAll('_', ' ').toLowerCase()} ·{' '}
                    {e.userFirstname
                      ? e.userFirstname + ' ' + (e.userLastname || '')
                      : e.actorId === 'SYSTEM'
                        ? 'System'
                        : 'Customer'}
                  </span>
                  <time className="text-xs text-muted-foreground">
                    {date(e.createdAt)} WAT
                  </time>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
      <Dialog
        open={!!editor}
        onOpenChange={(v) => {
          if (!v) setEditor(null);
        }}
      >
        <DialogContent className={styles.editorDialog}>
          <DialogHeader>
            <DialogTitle>
              {editor?.id ? 'Edit campaign draft' : 'Build a Group Buy'}
            </DialogTitle>
            <DialogDescription>
              Set up the product, confirm the numbers, then plan delivery. Save
              a draft to review before publishing.
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <CampaignEditor
              initial={editor}
              onSaved={async (id) => {
                setEditor(null);
                await load();
                await load(id);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!action}
        onOpenChange={(v) => {
          if (!v) setAction(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{action?.title}</DialogTitle>
            <DialogDescription>
              {action?.kind === 'publish'
                ? 'The published price and specifications become fixed. Confirm all costs and supplier availability first.'
                : action?.kind === 'cancel'
                  ? 'Paid participants will receive full refund entitlements. Refund access is required.'
                  : 'Save a clear record so the team and customers know what happens next.'}
            </DialogDescription>
          </DialogHeader>
          {action && (
            <form
              className={styles.form}
              onSubmit={async (e) => {
                e.preventDefault();
                const values = Object.fromEntries(
                    new FormData(e.currentTarget),
                  ),
                  body: Any = {
                    ...values,
                    action: action.kind,
                    id: c?.id,
                    revision: c?.revision,
                    purchaseId: action.purchaseId,
                  };
                if (action.kind === 'settings') {
                  body.enabled = values.enabled === 'on';
                  body.minimumParticipationMinor = Math.round(
                    Number(values.minimum || 0) * 100,
                  );
                }
                if (action.kind === 'publish')
                  body.confirmed = values.confirmed === 'on';
                if (action.kind === 'advance') {
                  body.receivedQuantity = Number(values.receivedQuantity);
                  body.verified = values.verified === 'on';
                }
                if (action.kind === 'invite')
                  body.emails = String(values.emails)
                    .split(/[\s,;]+/)
                    .filter(Boolean);
                await execute(body);
              }}
            >
              {action.kind === 'settings' && (
                <>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      name="enabled"
                      defaultChecked={!!data.settings?.enabled}
                    />{' '}
                    Allow new Group Buy purchases
                  </label>
                  <label>
                    Minimum participation total (₦)
                    <input
                      name="minimum"
                      type="number"
                      min={0}
                      step="0.01"
                      defaultValue={
                        Number(data.settings?.minimumParticipationMinor || 0) /
                        100
                      }
                    />
                    <small>
                      Independent of the ordinary procurement minimum. Set 0 for
                      no additional monetary minimum.
                    </small>
                  </label>
                </>
              )}
              {action.kind === 'publish' && (
                <label className={styles.check}>
                  <input required type="checkbox" name="confirmed" />{' '}
                  {c.unitPriceMinor == null
                    ? 'I checked the product details. Price and dates remain unconfirmed; customers can register interest but cannot pay.'
                    : 'I verified the supplier, quote validity, availability and inclusive price through arrival at our Lagos office.'}
                </label>
              )}
              {action.kind === 'invite' && (
                <div className={styles.form}>
                  {c.suggestionId && (
                    <button
                      type="button"
                      className={buttons.outline}
                      disabled={busy}
                      onClick={() =>
                        execute({
                          action: 'invite',
                          id: c.id,
                          supporters: true,
                        })
                      }
                    >
                      Invite people interested in this product
                    </button>
                  )}
                  <label>
                    Existing customers’ email addresses
                    <textarea
                      required
                      name="emails"
                      rows={5}
                      placeholder="One email per line, up to 100"
                    />
                    <small>
                      Only eligible active accounts are queued. Existing
                      unsubscribe, complaint and bounce exclusions remain in
                      place. You can also share the campaign link directly.
                    </small>
                  </label>
                </div>
              )}
              {action.kind === 'assign' && (
                <label>
                  Responsible admin
                  <select
                    required
                    name="adminId"
                    defaultValue={c.assignedAdminId || ''}
                  >
                    <option value="">Choose an admin</option>
                    {detail!.admins.map((a: Any) => (
                      <option key={a.pidUser} value={a.pidUser}>
                        {a.userFirstname} {a.userLastname}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {action.kind === 'issue' && (
                <label>
                  Issue or resolution
                  <textarea
                    maxLength={1000}
                    name="note"
                    defaultValue={c.issueNote || ''}
                  />
                  <small>
                    An issue blocks the next stage. Clear this field only when
                    it is resolved.
                  </small>
                </label>
              )}
              {action.kind === 'advance' && (
                <>
                  <p className="text-sm font-medium">
                    {stageLabels[c.status]} →{' '}
                    {
                      stageLabels[
                        campaignStages[
                          (campaignStages as readonly string[]).indexOf(
                            c.status,
                          ) + 1
                        ]
                      ]
                    }
                  </p>
                  {c.status === 'LOCKED' && (
                    <label className={styles.check}>
                      <input required name="verified" type="checkbox" />I
                      reconfirmed supplier availability. Sure Imports will
                      honour the paid inclusive price, including any cost
                      difference.
                    </label>
                  )}
                  {['PURCHASING', 'SHIPPED'].includes(c.status) && (
                    <>
                      <label>
                        Units physically received
                        <input
                          required
                          name="receivedQuantity"
                          type="number"
                          min={1}
                        />
                      </label>
                      <label className={styles.check}>
                        <input type="checkbox" required name="verified" /> I
                        checked the quantity and all product options against the
                        paid orders.
                      </label>
                    </>
                  )}
                  {c.status === 'CHINA_RECEIVED' && (
                    <label>
                      Shipment reference
                      <input
                        required
                        name="shipmentReference"
                        maxLength={191}
                      />
                    </label>
                  )}
                </>
              )}
              {action.kind === 'fulfil' && (
                <>
                  <label>
                    Handover method
                    <select name="status">
                      <option value="COLLECTED">
                        Collected at our Lagos office
                      </option>
                      <option value="DELIVERED">
                        Delivered to the customer
                      </option>
                    </select>
                  </label>
                  <label>
                    Confirmation reference / note
                    <textarea
                      name="note"
                      required
                      maxLength={500}
                      placeholder="Collection confirmation or the completed courier tracking reference"
                    />
                  </label>
                </>
              )}
              {error && (
                <p role="alert" className={styles.error}>
                  {error}
                </p>
              )}
              <div className={styles.actions}>
                <button
                  className={buttons.outline}
                  type="button"
                  onClick={() => setAction(null)}
                >
                  Back
                </button>
                <button
                  className={buttons.primary}
                  disabled={busy}
                  type="submit"
                >
                  {busy
                    ? 'Saving…'
                    : action.kind === 'publish'
                      ? 'Publish campaign'
                      : action.kind === 'invite'
                        ? 'Queue invitations'
                        : 'Confirm and save'}
                </button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <section className={styles.empty}>
      <PackageCheck size={38} />
      <h2>{title}</h2>
      <p>{text}</p>
    </section>
  );
}
function CampaignEditor({
  initial,
  onSaved,
}: {
  initial: Any;
  onSaved: (id: string) => Promise<void>;
}) {
  const [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [image, setImage] = useState(initial.imageUrl || '');
  const [preparing, setPreparing] = useState(initial.unitPriceMinor == null);
  const formRef = useRef<HTMLFormElement>(null);
  const [slug, setSlug] = useState(initial.slug || '');
  const [slugEdited, setSlugEdited] = useState(!!initial.slug);
  const [unitPrice, setUnitPrice] = useState(
    initial.unitPriceMinor ? String(Number(initial.unitPriceMinor) / 100) : '',
  );
  const goTo = (next: number) => {
    const form = formRef.current;
    if (!form || busy) return;
    if (next > step) {
      const fields = form.querySelectorAll<HTMLFieldSetElement>(
        'fieldset[data-editor-step]',
      );
      for (let i = 0; i < next; i++) {
        const invalid = Array.from(
          fields[i].querySelectorAll<
            HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
          >('input, textarea, select'),
        ).find((field) => !field.checkValidity());
        if (invalid) {
          setStep(i);
          requestAnimationFrame(() => {
            invalid.focus();
            invalid.reportValidity();
          });
          return;
        }
      }
    }
    setError('');
    setStep(next);
    requestAnimationFrame(() => form.parentElement?.scrollTo({ top: 0 }));
  };
  const local = (v: string) =>
    v
      ? new Date(new Date(v).getTime() + 3600000).toISOString().slice(0, 16)
      : '';
  const iso = (v: FormDataEntryValue | null) =>
    new Date(String(v) + ':00+01:00').toISOString();
  return (
    <form
      className={`${styles.form} ${styles.campaignForm}`}
      ref={formRef}
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (step < 2) {
          goTo(step + 1);
          return;
        }
        const fields = Array.from(
          e.currentTarget.querySelectorAll<
            HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
          >('input, textarea, select'),
        );
        const invalid = fields.find((field) => !field.checkValidity());
        if (invalid) {
          const section = invalid.closest('fieldset[data-editor-step]');
          setStep(Number(section?.getAttribute('data-editor-step') || 0));
          requestAnimationFrame(() => {
            invalid.focus();
            invalid.reportValidity();
          });
          return;
        }
        if (!image.trim()) {
          setStep(0);
          setError('Add a product image before saving this draft.');
          return;
        }
        setBusy(true);
        setError('');
        try {
          const f = new FormData(e.currentTarget),
            v = Object.fromEntries(f);
          const result = await api({
            action: 'save',
            id: initial.id,
            revision: initial.revision || 0,
            campaign: {
              ...v,
              imageUrl: image,
              variants: String(v.variants)
                .split('\n')
                .map((v) => v.trim())
                .filter(Boolean),
              preparing,
              unitPriceMinor: preparing
                ? null
                : Math.round(Number(v.unitPrice) * 100),
              minimumQuantity: Number(v.minimumQuantity),
              maximumQuantity: Number(v.maximumQuantity),
              minimumPerOrder: Number(v.minimumPerOrder),
              quantityStep: Number(v.quantityStep),
              maximumParticipants: v.maximumParticipants
                ? Number(v.maximumParticipants)
                : null,
              closesAt: preparing ? null : iso(f.get('closesAt')),
              quoteValidUntil: preparing ? null : iso(f.get('quoteValidUntil')),
              arrivalFrom: preparing ? null : v.arrivalFrom,
              arrivalTo: preparing ? null : v.arrivalTo,
              shippingMethod: preparing ? null : v.shippingMethod,
              suggestionId: initial.suggestionId || null,
            },
          });
          await onSaved(result.id);
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={preparing}
          onChange={(e) => setPreparing(e.target.checked)}
        />{' '}
        Working out best deals — collect interest without a price or payment
      </label>
      <p className="text-sm text-muted-foreground">
        {preparing
          ? 'Use verified product details and a proposed supplier MOQ. Leave all quote and delivery fields unconfirmed.'
          : 'Complete the supplier quote and inclusive Lagos price before opening paid orders.'}
      </p>
      <div className={styles.editorSteps}>
        {['Product', 'Price & quantity', 'Delivery & review'].map((s, i) => (
          <button
            type="button"
            key={s}
            aria-current={step === i ? 'step' : undefined}
            disabled={busy}
            onClick={() => goTo(i)}
          >
            <span>{i + 1}</span>
            {s}
          </button>
        ))}
      </div>
      <fieldset data-editor-step="0" hidden={step !== 0}>
        <div className={styles.form}>
          <div className={styles.editorHeading}>
            <h3>Make the product easy to choose</h3>
            <p>
              Use verified details and a clear photo. This is what resellers
              will see.
            </p>
          </div>
          <label>
            Product name
            <input
              name="title"
              required
              maxLength={120}
              defaultValue={initial.title}
              placeholder="e.g. USB-C fast charger and cable"
              onChange={(event) => {
                if (!slugEdited)
                  setSlug(
                    event.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, ''),
                  );
              }}
            />
          </label>
          <label>
            Page address
            <input
              name="slug"
              required
              maxLength={140}
              value={slug}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value);
              }}
              placeholder="rechargeable-desk-fans"
            />
            <small>
              sureimports.com/group-buy/{slug || 'your-product'} · generated
              from the name; you can edit it.
            </small>
          </label>
          <div className={styles.imageEditor}>
            <div className={styles.imagePreview}>
              {image ? (
                <img src={image} alt="Campaign preview" />
              ) : (
                <ImagePlus size={30} aria-hidden="true" />
              )}
            </div>
            <div className={styles.imageFields}>
              <label>
                Product image URL
                <input
                  value={image}
                  onChange={(e) => setImage(e.target.value)}
                  type="url"
                  placeholder="Cloudinary image URL"
                />
                <small>
                  Use an existing image or upload a sharp product photo.
                </small>
              </label>
              <label className={buttons.outline}>
                <ImagePlus size={16} />{' '}
                {image ? 'Replace photo' : 'Upload photo'}
                <input
                  className="sr-only"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setBusy(true);
                    setError('');
                    try {
                      const f = new FormData();
                      f.set('image', file);
                      const r = await fetch('/api/group-buy/media', {
                          method: 'POST',
                          body: f,
                        }),
                        d = await r.json();
                      if (!r.ok) throw Error(d.error);
                      setImage(d.url);
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              </label>
              <small>
                JPG, PNG or WebP · up to 3 MB. A sharp, uncluttered product
                image works best.
              </small>
            </div>
          </div>
          <label>
            Short introduction
            <textarea
              name="summary"
              required
              maxLength={300}
              defaultValue={initial.summary}
              rows={2}
              placeholder="Explain the product and why a reseller would stock it."
            />
          </label>
          <label>
            Product details
            <textarea
              name="description"
              required
              maxLength={10000}
              defaultValue={initial.description}
              rows={4}
            />
          </label>
          <label>
            Key specifications
            <textarea
              name="specifications"
              required
              maxLength={5000}
              defaultValue={initial.specifications}
              rows={3}
            />
          </label>
          <label>
            Available options
            <textarea
              name="variants"
              required
              defaultValue={
                Array.isArray(initial.variants)
                  ? initial.variants.join('\n')
                  : typeof initial.variants === 'string'
                    ? JSON.parse(initial.variants).join('\n')
                    : 'Standard'
              }
              rows={3}
            />
            <small>
              One exact selectable option per line. All options use this
              campaign’s unit price.
            </small>
          </label>
        </div>
      </fieldset>
      <fieldset data-editor-step="1" hidden={step !== 1}>
        <div className={styles.form}>
          <div className={styles.editorHeading}>
            <h3>
              {preparing
                ? 'Plan your reseller batch'
                : 'One price. Ready for Lagos.'}
            </h3>
            <p>
              Confirm the supplier’s MOQ and the full landed cost before taking
              payments.
            </p>
          </div>
          <div className={styles.info}>
            <ShieldCheck size={19} />
            <p>
              One complete price includes the product, China transport, shipping
              and clearing to Lagos. Allow for any confirmed handling costs and
              contingency. Optional onward delivery is paid separately.
            </p>
          </div>
          <label hidden={preparing}>
            Unit landed price in Lagos (₦)
            <input
              disabled={preparing}
              name="unitPrice"
              required
              type="number"
              min={1}
              step="0.01"
              value={unitPrice}
              onChange={(event) => setUnitPrice(event.target.value)}
              placeholder="0.00"
            />
          </label>
          <div className={styles.pricePreview}>
            <span>
              {preparing ? 'Interest stage' : 'A reseller’s starting order'}
            </span>
            <strong>
              {preparing
                ? 'No price or payment yet'
                : Number(unitPrice) > 0
                  ? money(Math.round(Number(unitPrice) * 100) * 50)
                  : 'Enter a unit price'}
            </strong>
            <small>
              {preparing
                ? 'The proposed MOQ is awaiting the supplier quote.'
                : '50 units · goods, shipping and clearing to Lagos included'}
            </small>
          </div>
          <div className={styles.formGrid}>
            {[
              [
                'minimumQuantity',
                preparing
                  ? 'Proposed supplier MOQ (total units)'
                  : 'Supplier MOQ (total units)',
                initial.minimumQuantity || '',
              ],
              [
                'maximumQuantity',
                preparing
                  ? 'Planning capacity (not confirmed stock)'
                  : 'Maximum available units',
                initial.maximumQuantity || '',
              ],
            ].map(([name, label, value]) => (
              <label key={String(name)}>
                {label}
                <input
                  required
                  type="number"
                  min={1}
                  name={String(name)}
                  defaultValue={value === '' ? '' : Number(value)}
                />
              </label>
            ))}
          </div>
          <label>
            Supplier link
            <input
              required
              name="supplierUrl"
              type="url"
              defaultValue={initial.supplierUrl}
            />
          </label>
          <label>
            Supplier checks & complete cost breakdown
            <textarea
              required
              name="costingNotes"
              maxLength={8000}
              rows={4}
              defaultValue={initial.costingNotes}
              placeholder="Record product price, exchange rate, domestic transport, freight, clearing, fees, handling, contingency, margin and quote evidence."
            />
            <small>
              Internal only. Customers see the inclusive unit price, not
              supplier costs.
            </small>
          </label>
          <input type="hidden" name="minimumPerOrder" value="50" />
          <input type="hidden" name="quantityStep" value="50" />
          <p className="text-sm text-muted-foreground">
            {preparing
              ? 'Each reseller expresses interest in at least 50 units, in multiples of 50. The proposed supplier MOQ is not yet a stock commitment.'
              : 'Each reseller buys at least 50 units, in multiples of 50. Enter the supplier’s actual MOQ above; this is the paid group target.'}
          </p>
        </div>
      </fieldset>
      <fieldset data-editor-step="2" hidden={step !== 2}>
        <div className={styles.form}>
          <div className={styles.editorHeading}>
            <h3>
              {preparing
                ? 'Review before collecting interest'
                : 'Set the dates and delivery plan'}
            </h3>
            <p>
              {preparing
                ? 'Dates and freight remain unconfirmed until the quote is ready. Choose who can discover the campaign.'
                : 'Give resellers a clear closing date and a realistic Lagos arrival window.'}
            </p>
          </div>
          <label>
            Maximum participants (optional)
            <input
              name="maximumParticipants"
              type="number"
              min={1}
              defaultValue={initial.maximumParticipants || ''}
            />
            <small>
              Leave empty to allow any number of people, subject to available
              stock.
            </small>
          </label>
          <div hidden={preparing} className={styles.formGrid}>
            <label>
              Orders close · WAT
              <input
                required
                disabled={preparing}
                name="closesAt"
                type="datetime-local"
                defaultValue={local(initial.closesAt)}
              />
            </label>
            <label>
              Supplier quote valid until · WAT
              <input
                required
                disabled={preparing}
                name="quoteValidUntil"
                type="datetime-local"
                defaultValue={local(initial.quoteValidUntil)}
              />
            </label>
          </div>
          <div hidden={preparing} className={styles.formGrid}>
            <label>
              Earliest estimated arrival
              <input
                required
                disabled={preparing}
                name="arrivalFrom"
                type="date"
                defaultValue={String(initial.arrivalFrom || '').slice(0, 10)}
              />
            </label>
            <label>
              Latest estimated arrival
              <input
                required
                disabled={preparing}
                name="arrivalTo"
                type="date"
                defaultValue={String(initial.arrivalTo || '').slice(0, 10)}
              />
            </label>
          </div>
          <div className={styles.formGrid}>
            <label hidden={preparing}>
              Shipping method
              <select
                disabled={preparing}
                name="shippingMethod"
                defaultValue={initial.shippingMethod || 'SEA'}
              >
                <option value="SEA">Sea freight</option>
                <option value="AIR">Air freight</option>
              </select>
            </label>
            <label>
              Campaign visibility
              <select
                name="visibility"
                defaultValue={initial.visibility || 'PUBLIC'}
              >
                <option value="PUBLIC">Public · discoverable</option>
                <option value="UNLISTED">Invitation link only</option>
              </select>
            </label>
          </div>
          <div className={styles.info}>
            <Check size={19} />
            <p>
              Saving creates a draft. Check the full campaign before publishing.
              Campaigns collecting interest can be updated while the quote is
              being prepared. Paid campaigns cannot be silently changed.
            </p>
          </div>
        </div>
      </fieldset>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.formFooter}>
        <Button
          variant="outline"
          type="button"
          disabled={step === 0 || busy}
          onClick={() => goTo(step - 1)}
        >
          Back
        </Button>
        <span>Step {step + 1} of 3</span>
        {step < 2 ? (
          <Button type="button" disabled={busy} onClick={() => goTo(step + 1)}>
            Continue
          </Button>
        ) : (
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving draft…' : 'Save draft'}
          </Button>
        )}
      </div>
    </form>
  );
}
