import research from './wholesale-phone-retail-research.json';

export const TARGET_RESELLER_ROOM_NGN = 30000;
const MAX_AGE_DAYS = 30;

export type RetailEvidence = {
  retailer: string;
  amountNgn: number;
  url: string;
  checkedAt: string;
  exactListing: boolean;
};

export type NegotiationFlag = 'negotiate' | 'verify' | 'variant' | 'no_match' | 'competitive';

type SavedBenchmark = {
  amountNgn: string;
  retailer: string;
  sourceUrl: string;
  checkedAt: string;
  ramStorage: string;
} | null;

function retailerKey(name: string) {
  if (/jumia/i.test(name)) return 'jumia';
  if (/slot/i.test(name)) return 'slot';
  if (/pointek/i.test(name)) return 'pointek';
  if (/konga/i.test(name)) return 'konga';
  return name.trim().toLowerCase();
}

function exactListing(url: string) {
  try {
    const path = new URL(url).pathname.toLowerCase();
    return /\/products?\/(?!-category\/)/.test(path) || path.endsWith('.html');
  } catch {
    return false;
  }
}

function current(date: string, now: Date) {
  const checked = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  const days = (now.getTime() - checked.getTime()) / 86400000;
  return Number.isFinite(days) && days >= -1 && days <= MAX_AGE_DAYS;
}

export function reviewWholesaleRetailPrice(input: {
  offerId: string;
  ramStorage: string;
  wholesaleNgn: number;
  variantConfirmationRequired: boolean;
  savedBenchmark?: SavedBenchmark;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const saved = (research.offers as Record<string, Array<{ retailer: string; amountNgn: number; url: string }>>)[input.offerId] ?? [];
  const candidates: RetailEvidence[] = saved.map(source => ({ ...source, checkedAt: research.checkedAt,
    exactListing: exactListing(source.url) }));
  const benchmark = input.savedBenchmark;
  if (benchmark && benchmark.ramStorage === input.ramStorage) candidates.push({
    retailer: benchmark.retailer, amountNgn: Number(benchmark.amountNgn),
    url: benchmark.sourceUrl, checkedAt: benchmark.checkedAt.slice(0, 10),
    exactListing: exactListing(benchmark.sourceUrl),
  });

  const byRetailer = new Map<string, RetailEvidence>();
  for (const source of candidates) {
    if (!current(source.checkedAt, now) || !Number.isFinite(source.amountNgn) ||
      source.amountNgn <= 0 || !source.url.startsWith('https://')) continue;
    const key = retailerKey(source.retailer);
    const previous = byRetailer.get(key);
    if (!previous || source.checkedAt >= previous.checkedAt) byRetailer.set(key, source);
  }
  const sources = [...byRetailer.values()].sort((a, b) => a.amountNgn - b.amountNgn);
  const exact = sources.filter(source => source.exactListing);
  const lowest = exact[0] ?? sources[0] ?? null;
  const gapNgn = lowest ? lowest.amountNgn - input.wholesaleNgn : null;
  const spread = exact.length >= 2 ?
    (exact.at(-1)!.amountNgn - exact[0].amountNgn) / exact[0].amountNgn : null;

  let flag: NegotiationFlag;
  if (input.variantConfirmationRequired) flag = 'variant';
  else if (!lowest) flag = 'no_match';
  else if (exact.length >= 1 && gapNgn! <= 0) flag = 'negotiate';
  else if (exact.length < 2 || (spread !== null && spread > 0.25)) flag = 'verify';
  else flag = gapNgn! < TARGET_RESELLER_ROOM_NGN ? 'negotiate' : 'competitive';

  return { flag, gapNgn, lowestRetailNgn: lowest?.amountNgn ?? null,
    evidence: exact.length >= 2 && (spread ?? 0) <= 0.25 ? 'matched' as const :
      exact.length ? 'single_listing' as const : sources.length ? 'category_only' as const : 'none' as const,
    sources };
}
