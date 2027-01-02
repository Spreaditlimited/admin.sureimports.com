import { customerShippingCosts } from "./customerShippingCosts";
import { procurementTrainingReward } from './trainingReward';
import { purchasingFeePercent } from './feePolicy';
import { orderDeviceRates, deviceShippingBreakdown } from './deviceShipping';
import { getDeviceShippingSettings } from './deviceShippingSettings';
import { prisma } from '@/lib/prisma';
import { procurementProductValue } from './productPricing';
import { destinationVatPercent } from './destinationVat';

const EDITABLE_ESTIMATE_STATUSES = new Set(['saved', 'on-hold']);

function finite(value: unknown, fallback = 0) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function shippingCostInUsd(
  measurement: number,
  rate: number,
  rateCurrency: 'USD' | 'NGN',
  ngnPerUsd: number,
) {
  const cost = measurement * rate;
  if (rateCurrency === 'NGN') {
    if (ngnPerUsd <= 0) throw new Error('Naira exchange rate is invalid.');
    return cost / ngnPerUsd;
  }
  return cost;
}

export async function getProcurementOrderLifecycle(pidOrder: string) {
  const order = await prisma.orders.findUnique({ where: { pidOrder } });
  if (!order) throw new Error('Order not found.');

  const [products, country, plan, financial, vatSettings] = await Promise.all([
    prisma.products.findMany({
      where: { pidOrder },
      orderBy: { id: 'asc' },
    }),
    order.destinationCountry
      ? prisma.country.findUnique({
          where: { pidCountry: order.destinationCountry },
          select: { countryName: true },
        })
      : null,
    order.shippingPlan
      ? prisma.shippingplan.findUnique({
          where: { pidShippingPlan: order.shippingPlan },
          select: {
            shippingPlanName: true,
            shippingPlanRate: true,
            shippingPlanUnit: true,
          },
        })
      : null,
    prisma.exchange_rate.findUnique({ where: { id: 1 } }),
    prisma.$queryRaw<{ procurementVatForeign: string }[]>`SELECT procurementVatForeign FROM exchange_rate WHERE id = 1`,
  ]);
  if (!financial) throw new Error('Financial configuration was not found.');

  if(order.orderType==='PARTNER_API'&&country?.countryName?.toLowerCase()==='nigeria'&&products.some(product=>(product.productCategory==='PHONE'&&order.devicePhoneRateNgn==null)||(product.productCategory==='LAPTOP'&&order.deviceLaptopRateNgn==null)))throw new Error('This partner order needs an approved device shipping rate before these products can be paid for.');
  const usesMeasurementPricing = order.shippingPricingVersion === 2;
  const useLatestEstimate = EDITABLE_ESTIMATE_STATUSES.has(order.status || '') && order.orderType !== 'PARTNER_API';
  const ngnPerUsd = useLatestEstimate
    ? finite(financial.exNairaToDollar)
    : finite(order.exchangeRate1, finite(financial.exNairaToDollar));
  const cnyPerUsd = useLatestEstimate
    ? finite(financial.exYuanToDollar)
    : finite(order.exchangeRate2, finite(financial.exYuanToDollar));
  if (ngnPerUsd <= 0 || cnyPerUsd <= 0) {
    throw new Error('Exchange-rate configuration is invalid.');
  }

  const productsTotalRaw = products.reduce(
    (total, product) =>
      total + finite(product.productQuantity) * finite(product.productPrice),
    0,
  );
  const ngnPerCny = useLatestEstimate ? finite(financial.exNairaToYuan) : finite(order.exchangeRate3);
  const productPricingVersion = useLatestEstimate ? 2 : order.productPricingVersion ?? 1;
  const productValue = procurementProductValue(productsTotalRaw, order.currencyType || 'USD', country?.countryName || '', { ngnPerUsd, cnyPerUsd, ngnPerCny }, productPricingVersion);
  const productsTotalUsd = productValue.usd;
  const deviceRates = order.status === 'saved' && order.orderType !== 'PARTNER_API' && country?.countryName?.trim().toLowerCase() === 'nigeria' ? await getDeviceShippingSettings() : orderDeviceRates(order, country?.countryName || '');
  const deviceShipping = deviceShippingBreakdown(products, deviceRates, order.shippingPricingVersion);
  const totalMeasurement = deviceShipping.measurement;

  const shippingRate = usesMeasurementPricing
    ? finite(order.shippingRateSnapshot)
    : finite(plan?.shippingPlanRate, 10);
  const shippingUnit: 'KG' | 'CBM' = usesMeasurementPricing
    ? order.shippingMeasurementUnit === 'CBM'
      ? 'CBM'
      : 'KG'
    : plan?.shippingPlanUnit === 'CBM'
      ? 'CBM'
      : 'KG';
  const shippingRateCurrency: 'USD' | 'NGN' = usesMeasurementPricing
    ? order.shippingRateCurrency === 'NGN'
      ? 'NGN'
      : 'USD'
    : 'USD';

  const domesticShippingCostUsd = 5;
  const dynamicInternationalShippingCostUsd = deviceShipping.totalNgn / ngnPerUsd + shippingCostInUsd(
    totalMeasurement,
    shippingRate,
    shippingRateCurrency,
    ngnPerUsd,
  );
  const dynamicEstimatedShippingCostUsd =
    domesticShippingCostUsd + dynamicInternationalShippingCostUsd;
  const invitationReward = useLatestEstimate
    ? await procurementTrainingReward(pidOrder, order.pidUser)
    : null;
  const serviceChargePercent = purchasingFeePercent({
    editable: useLatestEstimate,
    configured: financial.service_charge,
    snapshot: order.serviceCharge,
    invitationReward: invitationReward?.discounted,
  });
  const configuredVat = destinationVatPercent(
    country?.countryName || '',
    financial.vat,
    vatSettings[0]?.procurementVatForeign,
  );
  const vatPercent = useLatestEstimate
    ? configuredVat
    : finite(order.vat, configuredVat);
  const serviceChargeValueUsd =
    productsTotalUsd * (serviceChargePercent / 100);
  const vatValueUsd = serviceChargeValueUsd * (vatPercent / 100);
  const dynamicGrandTotalUsd =
    productsTotalUsd +
    dynamicEstimatedShippingCostUsd +
    serviceChargeValueUsd +
    vatValueUsd;

  const estimatedShippingCostUsd = useLatestEstimate
    ? dynamicEstimatedShippingCostUsd
    : finite(order.orderShippingCost, dynamicEstimatedShippingCostUsd);
  const grandTotalUsd = useLatestEstimate
    ? dynamicGrandTotalUsd
    : finite(order.orderTotalCost, dynamicGrandTotalUsd);
  // One primary-key read only after reconciliation; historical orders remain unchanged.
  const confirmedStages = ['pay-for-shipping', 'bank-pending-shipping-orders', 'in-transit', 'ready-for-pickup', 'completed'];
  let confirmedShippingCosts: ReturnType<typeof customerShippingCosts> = null;
  if (confirmedStages.includes(order.status || '')) {
    const [operations] = await prisma.$queryRaw<{ data: string }[]>`SELECT data FROM procurement_operations WHERE pidOrder=${pidOrder}`;
    if (operations) confirmedShippingCosts = customerShippingCosts(operations.data);
  }
  const actualAdditionalShippingCostUsd = Number(confirmedShippingCosts?.extraRmb || 0) / cnyPerUsd;
  const actualMeasurement = finite(order.orderWeight);
  const actualDomesticShippingCostUsd = finite(order.shippingCost1) / cnyPerUsd;
  const actualInternationalShippingCostUsd = deviceShipping.totalNgn / ngnPerUsd + shippingCostInUsd(
    deviceShipping.enabled && deviceShipping.otherLines === 0 ? 0 : actualMeasurement,
    shippingRate,
    shippingRateCurrency,
    ngnPerUsd,
  );
  const actualTotalShippingCostUsd =
    actualDomesticShippingCostUsd + actualInternationalShippingCostUsd + actualAdditionalShippingCostUsd;

  return {
    order,
    deviceShipping,
    products,
    destinationCountry: country?.countryName || '',
    shippingPlanName: plan?.shippingPlanName || '',
    usesMeasurementPricing,
    shippingRate,
    shippingUnit,
    shippingRateCurrency,
    productsTotalUsd,
    productsCount: products.length,
    totalMeasurement,
    domesticShippingCostUsd,
    internationalShippingCostUsd: useLatestEstimate
      ? dynamicInternationalShippingCostUsd
      : Math.max(estimatedShippingCostUsd - domesticShippingCostUsd, 0),
    estimatedShippingCostUsd,
    serviceChargePercent,
    serviceChargeValueUsd,
    vatPercent,
    vatValueUsd,
    grandTotalUsd,
    actualMeasurement,
    confirmedShippingCosts,
    actualAdditionalShippingCostUsd,
    actualDomesticShippingCostUsd,
    actualInternationalShippingCostUsd,
    actualTotalShippingCostUsd,
    costDifferenceUsd:
      actualTotalShippingCostUsd - estimatedShippingCostUsd,
    directRmbToNgn: productValue.direct,
    rates: { ngnPerUsd, cnyPerUsd, ngnPerCny },
  };
}
