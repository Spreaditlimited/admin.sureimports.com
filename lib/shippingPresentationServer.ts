import { prisma } from '@/lib/prisma';
import { shippingPresentationResolver } from './shippingPresentation';

export async function getShippingPresentation() {
  const [countries, plans] = await Promise.all([
    prisma.country.findMany({ select: { id: true, pidCountry: true, countrySlug: true, countryName: true } }),
    prisma.shippingplan.findMany({ select: { id: true, pidShippingPlan: true, shippingPlanSlug: true, shippingPlanName: true } }),
  ]);
  return shippingPresentationResolver(countries, plans);
}
