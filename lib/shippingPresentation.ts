/** Display-only shipping names and owner-approved transit estimates for every destination. */
const key = (value: unknown) => String(value || '').trim().toLowerCase().replace(/[_\s-]+/g, ' ');
const internal = (value: string) => /^(?:cty|shp)[a-z0-9_-]+$/i.test(value) || /^\d+$/.test(value) || /^[a-f0-9]{8}-[a-f0-9-]{27,}$/i.test(value);
const title = (value: string) => value.replace(/\b\w/g, char => char.toUpperCase());
const methods: Record<string, string> = {
  normal: 'Normal shipping', 'normal shipping': 'Normal shipping',
  special: 'Special shipping', 'special shipping': 'Special shipping',
  sea: 'Sea shipping', 'sea shipping': 'Sea shipping',
  express: 'Express shipping', 'express shipping': 'Express shipping',
};
const destinations: Record<string, string> = {
  ng: 'Nigeria', nga: 'Nigeria', nigeria: 'Nigeria',
  uk: 'United Kingdom', gb: 'United Kingdom', gbr: 'United Kingdom', 'united kingdom': 'United Kingdom',
  us: 'United States', usa: 'United States', 'united states': 'United States',
  ca: 'Canada', canada: 'Canada', za: 'South Africa', 'south africa': 'South Africa',
};
export function destinationLabel(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return 'Not specified';
  if (internal(raw)) return 'Destination unavailable';
  const normalized = key(raw);
  if (destinations[normalized]) return destinations[normalized];
  if (/^[a-z]{2}$/i.test(raw)) {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(raw.toUpperCase());
    if (name && name !== raw.toUpperCase()) return name;
  }
  return title(normalized);
}
export function shippingMethodLabel(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return 'Not specified';
  if (internal(raw)) return 'Shipping method unavailable';
  return methods[key(raw)] || title(key(raw));
}
export function shippingTimeline(_destination: unknown, method: unknown, existing: string | null = null) {
  const estimates: Record<string, string> = {
    'Normal shipping': '7–10 business days', 'Special shipping': '10–15 business days',
    'Sea shipping': '60 days', 'Express shipping': '2–5 days',
  };
  return estimates[shippingMethodLabel(method)] || existing;
}
export function shippingOptionLabel(method: unknown, destination: unknown, existing: string | null = null) {
  const estimate = shippingTimeline(destination, method, existing);
  return `${shippingMethodLabel(method)}${estimate ? ` · ${estimate}` : ''}`;
}

type Country = { id?: number; pidCountry: string; countrySlug?: string | null; countryName: string | null };
type Plan = { id?: number; pidShippingPlan: string; shippingPlanSlug?: string | null; shippingPlanName: string | null };
export function shippingPresentationResolver(countries: Country[], plans: Plan[]) {
  const countryNames = new Map<string, string>();
  const planNames = new Map<string, string>();
  for (const country of countries) for (const value of [country.id, country.pidCountry, country.countrySlug, country.countryName]) {
    if (value !== null && value !== undefined && country.countryName) countryNames.set(key(value), destinationLabel(country.countryName));
  }
  for (const plan of plans) for (const value of [plan.id, plan.pidShippingPlan, plan.shippingPlanSlug, plan.shippingPlanName]) {
    if (value !== null && value !== undefined && plan.shippingPlanName) planNames.set(key(value), shippingMethodLabel(plan.shippingPlanName));
  }
  const country = (value: unknown) => countryNames.get(key(value)) || destinationLabel(value);
  const method = (value: unknown) => planNames.get(key(value)) || shippingMethodLabel(value);
  return { country, method, timeline: (destination: unknown, plan: unknown) => shippingTimeline(country(destination), method(plan)) };
}
