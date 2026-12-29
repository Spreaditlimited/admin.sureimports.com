import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import catalogue from "./catalogue.json";
import {
  canQuote,
  referenceVehiclePrice,
  priceVehicle,
  vehicleOptionalPrice,
  vehicleShippingVariant,
  type Rates,
  type VehicleModel,
} from "./policy";

export const vehicleCatalogue = cache(async function vehicleCatalogue() {
  if (process.env.VEHICLE_CATALOGUE_PREVIEW === "1")
    return catalogue as VehicleModel[];
  try {
    const rows = await prisma.vehicle_models.findMany({
      orderBy: { createdAt: "asc" },
    });
    return rows.length
      ? (rows as unknown as VehicleModel[]).map((model) => ({
          ...model,
          variants: model.variants.map((v) =>
            vehicleShippingVariant(v, model.powertrain),
          ),
        }))
      : (catalogue as VehicleModel[]);
  } catch (error) {
    // A pre-migration preview may show the supplied range, but cannot accept orders.
    if ((error as { code?: string }).code === "P2021")
      return catalogue as VehicleModel[];
    throw error;
  }
});
export async function vehicleRates(): Promise<Rates> {
  if (process.env.VEHICLE_CATALOGUE_PREVIEW === "1")
    return { ngnPerRmb: 0, ngnPerCbm: 0 };
  const row = await prisma.exchange_rate.findUnique({
    where: { id: 1 },
    select: {
      exNairaToYuan: true,
      exNairaToDollar: true,
      quotationSeaRateNgnPerCbm: true,
      vehicleMarkupPercent: true,
      vehicleElectricSeaRateNgnPerCbm: true,
      vehicleConventionalSeaRateNgnPerCbm: true,
    },
  });
  return {
    markupPercent: Number(row?.vehicleMarkupPercent ?? 10),
    ngnPerUsd: Number(row?.exNairaToDollar || 0),
    ngnPerRmb: Number(row?.exNairaToYuan || 0),
    ngnPerCbm: Number(row?.quotationSeaRateNgnPerCbm || 0),
    electricNgnPerCbm: Number(
      row?.vehicleElectricSeaRateNgnPerCbm ??
        row?.quotationSeaRateNgnPerCbm ??
        0,
    ),
    conventionalNgnPerCbm: Number(
      row?.vehicleConventionalSeaRateNgnPerCbm ??
        row?.quotationSeaRateNgnPerCbm ??
        0,
    ),
  };
}
export function publicVehicle(model: VehicleModel, rates: Rates) {
  return {
    slug: model.slug,
    createdAt: model.createdAt ? new Date(model.createdAt).toISOString() : null,
    name: model.name,
    category: model.category,
    powertrain: model.powertrain,
    description: model.description,
    images: model.images,
    youtubeUrls: model.youtubeUrls,
    variants: model.variants.map((input) => {
      const v = vehicleShippingVariant(input, model.powertrain);
      const {
        manufacturerRmb: _cost,
        manufacturerUsd: _usdCost,
        manufacturerUsdMax: _usdMax,
        priceCurrency: _currency,
        source: _source,
        pricingRates: _pricingRates,
        shippingEstimateNgn: _shippingEstimateNgn,
        optionals: _optionals,
        priceConfirmed: _price,
        specificationsConfirmed: _specs,
        ...spec
      } = v;
      return {
        ...spec,
        optionals: (v.optionals || []).map((o) => ({
          id: o.id,
          name: o.name,
          description: o.description,
          unitNgn: vehicleOptionalPrice(o, v, rates),
        })),
        indicativePrice: referenceVehiclePrice(v, rates),
        price: canQuote(v, rates) ? priceVehicle(v, rates) : null,
      };
    }),
  };
}
export type PublicVehicle = ReturnType<typeof publicVehicle>;
