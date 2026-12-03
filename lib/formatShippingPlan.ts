import { shippingMethodLabel } from './shippingPresentation';

export function formatShippingPlanDisplay(value: string | null | undefined) {
  return shippingMethodLabel(value);
}
