'use client';

import { DisclosureSummary } from '@/components/ui/disclosure';
import { useMemo, useState } from 'react';
import offers from '@/lib/wholesale-phone-offers.json';
import research from '@/lib/wholesale-phone-retail-research.json';
import { reviewWholesaleRetailPrice, TARGET_RESELLER_ROOM_NGN } from '@/lib/wholesale-phone-negotiation';

type Override = { offerId: string; supplierUsdOverride: string | null };
type Benchmark = { offerId: string; amountNgn: string; retailer: string; sourceUrl: string;
  checkedAt: string; ramStorage: string };
type Filter = 'negotiate' | 'attention' | 'all' | 'competitive';
const naira = (amount: number) => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', maximumFractionDigits: 0,
}).format(amount);

export default function NegotiationWatchlist({ rate, allowanceNgn, markupNgn,
  overrides, benchmarks }: {
  rate: number; allowanceNgn: number; markupNgn: number;
  overrides: Override[]; benchmarks: Benchmark[];
}) {
  const [filter, setFilter] = useState<Filter>('negotiate');
  const rows = useMemo(() => offers.map(offer => {
    const override = overrides.find(row => row.offerId === offer.offerId);
    const usd = Number(override?.supplierUsdOverride || offer.supplierUsd);
    const wholesaleNgn = Math.round(usd * rate + allowanceNgn + markupNgn);
    const comparison = reviewWholesaleRetailPrice({
      offerId: offer.offerId, ramStorage: offer.ramStorage, wholesaleNgn,
      variantConfirmationRequired: offer.variantConfirmationRequired,
      savedBenchmark: benchmarks.find(row => row.offerId === offer.offerId) ?? null,
    });
    return { offer, wholesaleNgn, ...comparison };
  }), [rate, allowanceNgn, markupNgn, overrides, benchmarks]);
  const attention = rows.filter(row => row.flag !== 'competitive');
  const visible = (filter === 'all' ? rows : filter === 'competitive' ? rows.filter(row => row.flag === 'competitive') : filter === 'negotiate' ? rows.filter(row => row.flag === 'negotiate') : attention)
    .sort((a, b) => {
      const rank = { negotiate: 0, verify: 1, variant: 2, no_match: 3, competitive: 4 };
      return rank[a.flag] - rank[b.flag] || (a.gapNgn ?? Infinity) - (b.gapNgn ?? Infinity);
    });
  const negotiateCount = rows.filter(row => row.flag === 'negotiate').length;
  const verifyCount = rows.filter(row => row.flag === 'verify').length;
  const missingCount = rows.filter(row => row.flag === 'variant' || row.flag === 'no_match').length;

  return <section className="rounded-xl border border-border bg-card p-5 shadow-soft">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-wider text-primary">Private supplier review</p><h2 className="mt-1 text-lg font-semibold">Negotiation watchlist</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Compare proposed wholesale prices with dated Nigerian retail observations. We flag prices with less than {naira(TARGET_RESELLER_ROOM_NGN)} of reseller room for supplier discussion. This is internal research; confirm the exact variant, current price and stock before negotiating.</p></div>
      <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">Research snapshot · {new Date(`${research.checkedAt}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
    </div>
    <div className="mt-5 grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-border bg-muted/20 p-4"><p className="text-xs text-muted-foreground">Negotiate supplier price</p><p className="mt-1 text-2xl font-bold text-foreground">{negotiateCount}</p></div>
      <div className="rounded-xl border border-border bg-muted/20 p-4"><p className="text-xs text-muted-foreground">Verify retail comparison</p><p className="mt-1 text-2xl font-bold text-foreground">{verifyCount}</p></div>
      <div className="rounded-xl border border-border bg-muted/20 p-4"><p className="text-xs text-muted-foreground">Match or variant needed</p><p className="mt-1 text-2xl font-bold text-foreground">{missingCount}</p></div>
    </div>
    <div className="mt-5 flex flex-wrap gap-2" aria-label="Filter negotiation flags">
      {([['negotiate', 'Negotiate'], ['attention', 'Needs review'], ['all', 'All offers'], ['competitive', 'Room shown']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value} className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${filter === value ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-muted-foreground hover:text-foreground'}`}>{label}</button>)}
    </div>
    <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="border-b border-border text-xs uppercase text-muted-foreground"><tr><th className="py-3 pr-3">Supplier offer</th><th className="pr-3">Wholesale / phone</th><th className="pr-3">Retail observation</th><th className="pr-3">Difference</th><th>Flag and evidence</th></tr></thead><tbody>
      {visible.map(row => {
        const label = row.flag === 'negotiate' ? 'Negotiate' : row.flag === 'verify' ? 'Verify comparison' : row.flag === 'variant' ? 'Confirm variant' : row.flag === 'no_match' ? 'Find retail match' : 'Room shown';
        const tone = row.flag === 'negotiate' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200' : row.flag === 'competitive' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200' : 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200';
        return <tr key={row.offer.offerId} className="align-top border-b border-border/70"><td className="py-4 pr-3"><strong className="block text-foreground">{row.offer.model}</strong><span className="text-xs text-muted-foreground">{row.offer.ramStorage} · {row.offer.offerId}</span></td><td className="py-4 pr-3 font-semibold">{naira(row.wholesaleNgn)}</td><td className="py-4 pr-3">{row.lowestRetailNgn === null ? 'No current match' : <><span className="font-semibold">{naira(row.lowestRetailNgn)}</span><span className="block text-xs text-muted-foreground">{row.evidence === 'category_only' ? 'Category reference only' : row.evidence === 'single_listing' ? 'One exact listing' : 'Matched listings'}</span></>}</td><td className="py-4 pr-3">{row.gapNgn === null ? '—' : <span className={row.gapNgn < 0 ? 'font-semibold text-rose-700 dark:text-rose-300' : 'text-foreground'}>{row.gapNgn < 0 ? '−' : '+'}{naira(Math.abs(row.gapNgn))}</span>}</td><td className="py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${tone}`}>{label}</span>{row.sources.length > 0 && <details className="mt-2 text-xs"><DisclosureSummary className="cursor-pointer font-semibold text-primary">{row.sources.length} dated {row.sources.length === 1 ? 'source' : 'sources'}</DisclosureSummary><ul className="mt-2 space-y-2">{row.sources.map(source => <li key={`${source.retailer}-${source.url}`}><a href={source.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">{source.retailer}</a> · {naira(source.amountNgn)} · {source.checkedAt} · {source.exactListing ? 'product listing' : 'category reference'}</li>)}</ul></details>}</td></tr>;
      })}
    </tbody></table></div>
    <p className="mt-4 text-xs leading-5 text-muted-foreground">Difference = observed retail price minus proposed wholesale price per phone. Category pages and single listings are review signals, not confirmed exact-variant comparisons. This watchlist does not change public pricing.</p>
  </section>;
}
