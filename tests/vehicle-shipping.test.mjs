import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_VEHICLE_MARKUP_PERCENT,
  vehicleShippingVariant,
  priceVehicle,
  referenceVehiclePrice,
  vehiclePricingRates,
  priceVehicleWithOptionals,
} from "../lib/vehicles/policy.ts";
const rates = {
  ngnPerRmb: 230,
  ngnPerUsd: 1500,
  ngnPerCbm: 450000,
  electricNgnPerCbm: 800000,
  conventionalNgnPerCbm: 500000,
  markupPercent: 10,
};
const variant = {
  id: "test",
  name: "Test",
  manufacturerRmb: 100000,
  lengthMm: 5000,
  widthMm: 2000,
  heightMm: 2000,
  priceConfirmed: true,
  specificationsConfirmed: true,
};
test("BEV and EREV use vehicle rates without changing procurement shipping", () => {
  for (const powertrain of ["Electric", "Hybrid"]) {
    const v = vehicleShippingVariant(variant, powertrain);
    const price = priceVehicle(v, rates);
    assert.equal(price.shippingNgn, 16000000);
    assert.equal(price.vehicleNgn, 25300000);
    assert.equal(price.totalNgn, 41300000);
    assert.equal(priceVehicle(v, rates, 3).shippingNgn, 48000000);
  }
  for (const powertrain of ["Petrol", "Diesel"])
    assert.equal(
      priceVehicle(vehicleShippingVariant(variant, powertrain), rates)
        .shippingNgn,
      10000000,
    );
  assert.equal(rates.ngnPerCbm, 450000);
  assert.equal(DEFAULT_VEHICLE_MARKUP_PERCENT, 10);
});
test("RMB, USD and supplier ranges all use current exchange rates", () => {
  const v = vehicleShippingVariant(variant, "Electric");
  const old = priceVehicle(v, rates);
  assert.equal(
    priceVehicle(v, { ...rates, ngnPerRmb: 250 }).vehicleNgn,
    27500000,
  );
  const usd = { ...v, priceCurrency: "USD", manufacturerUsd: 10000 };
  assert.equal(priceVehicle(usd, rates).vehicleNgn, 16500000);
  assert.equal(
    priceVehicle(usd, { ...rates, ngnPerUsd: 1600 }).vehicleNgn,
    17600000,
  );
  const estimate = referenceVehiclePrice(
    { ...usd, referenceOnly: true, manufacturerUsdMax: 20000 },
    rates,
  );
  assert.equal(estimate.shippingNgn, 16000000);
  assert.equal(estimate.landedMinNgn, 32500000);
  assert.equal(estimate.landedMaxNgn, 49000000);
  assert.equal(old.vehicleNgn, 25300000);
});
test("agreed shipping replaces CBM shipping and keeps vehicle/extra FX dynamic", () => {
  const v = vehicleShippingVariant(
    {
      ...variant,
      manufacturerRmb: 67383,
      lengthMm: 4050,
      widthMm: 1758,
      heightMm: 1580,
      shippingEstimateNgn: 9000000,
      optionals: [
        {
          id: "camera",
          name: "Camera",
          currency: "RMB",
          supplierPrice: 5000,
          priceConfirmed: true,
        },
      ],
    },
    "Electric",
  );
  const quote = priceVehicleWithOptionals(v, rates, 2, ["camera"]);
  assert.equal(quote.shippingNgn, 18000000);
  assert.equal(quote.optionalsNgn, 2530000);
  assert.equal(quote.totalNgn, 54625798);
  const next = priceVehicleWithOptionals(v, { ...rates, ngnPerRmb: 240 }, 1, [
    "camera",
  ]);
  assert.equal(next.shippingNgn, 9000000);
  assert.equal(next.optionalsNgn, 1320000);
  assert.equal(quote.shippingNgn, 18000000);
});
test("invalid shipping inputs fail closed instead of silently using another rate", () => {
  for (const shippingEstimateNgn of [0, -1, NaN, Infinity, 1.001])
    assert.equal(
      priceVehicle({ ...variant, shippingEstimateNgn }, rates),
      null,
    );
  assert.equal(
    vehiclePricingRates({ ...variant, shippingClass: "unknown" }, rates),
    null,
  );
  for (const electricNgnPerCbm of [0, -1, NaN, Infinity])
    assert.equal(
      priceVehicle(vehicleShippingVariant(variant, "Electric"), {
        ...rates,
        electricNgnPerCbm,
      }),
      null,
    );
});
