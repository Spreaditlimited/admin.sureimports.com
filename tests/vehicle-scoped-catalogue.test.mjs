import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as policy from "../lib/vehicles/policy.ts";
const scoped = { markupPercent: 10, ngnPerRmb: 230, ngnPerCbm: 600000 };
const variant = {
  id: "330-km",
  name: "330 km",
  manufacturerRmb: 67383,
  priceCurrency: "RMB",
  manufacturerUsd: null,
  manufacturerUsdMax: null,
  lengthMm: 4050,
  widthMm: 1758,
  heightMm: 1580,
  batteryKwh: 31.9,
  rangeKm: 330,
  seats: 5,
  cargoM3: null,
  rangeStandard: "CLTC",
  source: "Owner quote",
  priceConfirmed: true,
  specificationsConfirmed: true,
  pricingRates: scoped,
};
const model = {
  slug: "wuling-bingo-pro",
  name: "Wuling Bingo Pro",
  category: "Passenger cars",
  powertrain: "Electric",
  description: "A five-seat electric hatchback.",
  images: [],
  youtubeUrls: [
    "https://res.cloudinary.com/djprcwnsz/video/upload/v1790000000/sureimports/vehicles/wuling.mp4",
  ],
  variants: [variant],
  published: true,
};
function harness({
  pricing = true,
  existingRates = scoped,
  existingOptionals = undefined,
  access = true,
} = {}) {
  const writes = [];
  const updatedAt = new Date("2026-12-28T10:00:00Z");
  const tx = {
    vehicle_models: {
      findUnique: async () => ({
        slug: model.slug,
        updatedAt,
        variants: [
          {
            ...variant,
            pricingRates: existingRates,
            optionals: existingOptionals,
          },
        ],
      }),
      updateMany: async ({ data }) => {
        writes.push(data);
        return { count: 1 };
      },
    },
  };
  class ContentConflict extends Error {}
  const mocks = {
    "@/lib/activity/route": { withAdminActivity: (_path, handler) => handler },
    "@/lib/commerce-content/listing-store": {
      parseListingContent: (v) => v,
      saveListingContent: async () => {},
    },
    "@/lib/commerce-content/listing": {
      listingKey: (_type, slug) => "listing.vehicle." + slug,
    },
    "@/lib/commerce-content/store": { ContentConflict },
    "@/lib/vehicles/plans": { getPlanSettings: async () => ({}) },
    "@/lib/prisma": { prisma: { $transaction: async (fn) => fn(tx) } },
    "@/lib/vehicles/access": {
      vehicleAdmin: async (_write, price) =>
        !access
          ? null
          : price
            ? pricing
              ? { pidUser: "admin-test" }
              : null
            : { pidUser: "admin-test" },
    },
    "@/lib/vehicles/data": {
      vehicleCatalogue: async () => [],
      vehicleRates: async () => ({}),
    },
    "@/lib/vehicles/http": {
      sameOrigin: () => {},
      inputText: (v, _name, _max, required = true) => {
        if (required && !v) throw Error("Required");
        return String(v || "");
      },
    },
    "@/lib/vehicles/policy": policy,
    "@/lib/vehicles/catalogue.json": [],
  };
  const module = { exports: {} };
  const code = ts.transpileModule(
    readFileSync(
      new URL("../app/api/vehicles/catalogue/route.ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (id) => {
      if (!(id in mocks)) throw Error("Unmocked " + id);
      return mocks[id];
    },
    Date,
    URL,
    Response,
    Set,
    Error,
    Promise,
  });
  return {
    writes,
    post: async (patch = {}) =>
      module.exports.POST(
        new Request("https://admin.sureimports.com/api/vehicles/catalogue", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: { ...model, ...patch },
            originalSlug: model.slug,
            originalUpdatedAt: updatedAt.toISOString(),
            listingContent: { data: { body: "Existing guide" } },
          }),
        }),
      ),
  };
}
test("pricing admin saves scoped rates and Cloudinary video without changing shared rates", async () => {
  const h = harness();
  const r = await h.post();
  assert.equal(r.status, 200);
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.writes[0].variants[0].pricingRates)),
    scoped,
  );
  assert.deepEqual(h.writes[0].youtubeUrls, model.youtubeUrls);
});
test("catalogue editor preserves an existing pricing override while editing content", async () => {
  const h = harness({ pricing: false });
  assert.equal(
    (await h.post({ description: "A revised useful description." })).status,
    200,
  );
  assert.equal(h.writes.length, 1);
});
test("catalogue access cannot create or remove scoped rates after pricing permission is revoked", async () => {
  for (const existingRates of [null, scoped]) {
    const h = harness({ pricing: false, existingRates });
    const variants = [
      { ...variant, pricingRates: existingRates ? undefined : scoped },
    ];
    const r = await h.post({ variants });
    assert.equal(r.status, 400);
    assert.match((await r.json()).message, /Pricing access/);
    assert.equal(h.writes.length, 0);
  }
});
test("invalid override never reaches persistence", async () => {
  const h = harness();
  const r = await h.post({
    variants: [{ ...variant, pricingRates: { ...scoped, ngnPerCbm: 0 } }],
  });
  assert.equal(r.status, 400);
  assert.equal(h.writes.length, 0);
});
test("unsupported video URL is rejected before catalogue writes", async () => {
  const h = harness();
  assert.equal(
    (await h.post({ youtubeUrls: ["https://evil.test/video.mp4"] })).status,
    400,
  );
  assert.equal(h.writes.length, 0);
});
test("revoked vehicle access denies all catalogue writes", async () => {
  const h = harness({ access: false });
  assert.equal((await h.post()).status, 403);
  assert.equal(h.writes.length, 0);
});

const camera = {
  id: "360-camera",
  name: "360° camera",
  supplierPrice: 5000,
  currency: "RMB",
  priceConfirmed: true,
};
test("pricing admin can add confirmed optional extras to a configuration", async () => {
  const h = harness();
  assert.equal(
    (await h.post({ variants: [{ ...variant, optionals: [camera] }] })).status,
    200,
  );
  assert.equal(h.writes[0].variants[0].optionals[0].supplierPrice, 5000);
});
test("catalogue editors preserve optional extras, including normalized descriptions", async () => {
  const h = harness({ pricing: false, existingOptionals: [camera] });
  assert.equal(
    (await h.post({ variants: [{ ...variant, optionals: [camera] }] })).status,
    200,
  );
});
test("pricing access is required to add extras and duplicate extras are rejected", async () => {
  const h = harness({ pricing: false });
  assert.equal(
    (await h.post({ variants: [{ ...variant, optionals: [camera] }] })).status,
    400,
  );
  assert.equal(h.writes.length, 0);
  const d = harness();
  assert.equal(
    (await d.post({ variants: [{ ...variant, optionals: [camera, camera] }] }))
      .status,
    400,
  );
  assert.equal(d.writes.length, 0);
});

test("catalogue editors cannot change shipping category or agreed shipping after pricing revocation", async () => {
  for (const patch of [
    { shippingClass: "conventional" },
    { shippingEstimateNgn: 9000000 },
  ]) {
    const h = harness({ pricing: false });
    const r = await h.post({ variants: [{ ...variant, ...patch }] });
    assert.equal(r.status, 400);
    assert.match((await r.json()).message, /Pricing access/);
    assert.equal(h.writes.length, 0);
  }
});
test("pricing administrators can save category and agreed shipping without pinning FX", async () => {
  const h = harness({ existingRates: null });
  const r = await h.post({
    variants: [
      {
        ...variant,
        pricingRates: undefined,
        shippingClass: "electric",
        shippingEstimateNgn: 9000000,
      },
    ],
  });
  assert.equal(r.status, 200);
  assert.equal(h.writes[0].variants[0].shippingEstimateNgn, 9000000);
  assert.equal(h.writes[0].variants[0].pricingRates, undefined);
});
