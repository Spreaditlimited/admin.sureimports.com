export type RequestedShipping = {
  country: string | null;
  planId: string | null;
  planName: string | null;
  unit: 'KG' | 'CBM';
  destination: string;
};
export type WarehouseShippingRoute = {
  id: string;
  countryId: string;
  name: string;
  country: string;
  unit: 'KG' | 'CBM';
  rate: string;
  currency: string;
};
export type ShipmentArrangement = 'REQUESTED' | 'SPLIT' | 'EXTERNAL';
export function shippingRouteLabel(name: string | null | undefined) {
  if (!name) return 'Shipping method not recorded';
  if (/SEA/i.test(name)) return 'Sea shipping';
  if (/EXPRESS/i.test(name)) return 'Express air shipping';
  if (/NORMAL/i.test(name)) return 'Standard air shipping';
  if (/SPECIAL/i.test(name)) return 'Special air shipping';
  return name.replaceAll('_', ' ');
}
export function requestedShipmentDefaults(
  request: RequestedShipping | undefined,
  routes: WarehouseShippingRoute[],
) {
  // Only inherit the route actually requested. Never select the first available
  // air service when a saved route has been retired or cannot be resolved.
  const route = routes.find((r) => r.id === request?.planId);
  const method = /SEA/i.test(route?.name || request?.planName || '')
    ? 'SEA'
    : 'AIR';
  return {
    route,
    method: method as 'AIR' | 'SEA',
    planId: route?.id || '',
    unit: route?.unit || request?.unit || 'KG',
    destination: request?.destination || '',
  };
}
