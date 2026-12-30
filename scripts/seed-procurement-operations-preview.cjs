process.chdir(require("node:path").resolve(__dirname, ".."));
const { createRequire } = require("node:module"),
  req = createRequire(process.cwd() + "/package.json");
req("@next/env").loadEnvConfig(process.cwd(), true);
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = req("typescript"),
  bcrypt = req("bcryptjs"),
  { PrismaClient } = req("@prisma/client");
const u = new URL(process.env.DATABASE_URL);
assert(
  u.hostname === "127.0.0.1" &&
    u.port === "13317" &&
    u.pathname === "/sureimports_cms_preview",
);
const db = new PrismaClient(),
  cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const result = {};
  cache.set(file, result);
  new Function(
    "exports",
    "require",
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(result, (id) =>
    id.startsWith(".")
      ? load(path.resolve(path.dirname(file), id + ".ts"))
      : req(id),
  );
  return result;
}
const { operationsStore, ensureOperations } = load(
    "lib/procurement/operations-store.ts",
  ),
  store = operationsStore(db);
const buyer = "LOCAL_BUYER_PREVIEW",
  reviewer = "LOCAL_REVIEWER_PREVIEW",
  warehouse = "LOCAL_WAREHOUSE_PREVIEW",
  funding = "LOCAL_FUNDING_PREVIEW",
  order = "LOCAL_BUYER_ORDER_2";
(async () => {
  const [rates] =
    await db.$queryRaw`SELECT exYuanToDollar,exNairaToDollar,exNairaToYuan FROM exchange_rate WHERE id=1`;
  assert(
    Number(rates.exYuanToDollar) > 0 && Number(rates.exNairaToDollar) > 0,
    "Copy verified public exchange settings into the local preview before seeding.",
  );
  for (const [id, name, email, key] of [
    [
      warehouse,
      "Warehouse",
      "warehouse-preview@example.invalid",
      "procurement_warehouse",
    ],
    [
      funding,
      "Funding",
      "funding-preview@example.invalid",
      "procurement_funding",
    ],
  ]) {
    const hash = await bcrypt.hash("Preview-Only-2026!", 10);
    await db.admin.upsert({
      where: { pidUser: id },
      create: {
        pidUser: id,
        userFirstname: name,
        userLastname: "Preview",
        userEmail: email,
        userPassword: hash,
        userStatus: "L2",
      },
      update: { userPassword: hash },
    });
    await db.admin_permissions.upsert({
      where: { pidUser_serviceKey: { pidUser: id, serviceKey: key } },
      create: {
        pidPermission: id,
        pidUser: id,
        serviceKey: key,
        canView: true,
        canEdit: true,
      },
      update: { canView: true, canEdit: true },
    });
  }
  const country = await db.country.findFirst({
      where: { countryName: "Nigeria" },
      select: { pidCountry: true },
    }),
    plan = await db.shippingplan.findFirst({
      where: { shippingPlanName: "NORMAL_SHIPPING" },
      select: { pidShippingPlan: true },
    });
  assert(country && plan);
  await db.orders.updateMany({
    where: { pidOrder: { startsWith: "LOCAL_BUYER_ORDER_" } },
    data: {
      destinationCountry: country.pidCountry,
      shippingPlan: plan.pidShippingPlan,
      exchangeRate1: String(rates.exNairaToDollar),
      exchangeRate2: String(rates.exYuanToDollar),
      exchangeRate3: String(rates.exNairaToYuan),
      orderShippingCost: "30",
      orderTotalCost: "150",
      shippingMeasurementUnit: "KG",
      shippingPricingVersion: 2,
      shippingRateSnapshot: 14,
      shippingRateCurrency: "USD",
    },
  });
  const purchase = await db.orders.findUnique({
    where: { pidOrder: order },
    select: { pidOrder: true },
  });
  assert(purchase);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${order} FOR UPDATE`;
    await ensureOperations(tx, order);
  });
  async function doc() {
    const [r] =
      await db.$queryRaw`SELECT revision,data FROM procurement_operations WHERE pidOrder=${order}`;
    return {
      ...r,
      data: typeof r.data === "string" ? JSON.parse(r.data) : r.data,
    };
  }
  async function act(role, action, body) {
    const id = { buyer, reviewer, warehouse, funding }[role],
      r = await doc();
    return store.act(
      order,
      {
        pidUser: id,
        buyer: role === "buyer",
        reviewer: role === "reviewer",
        warehouse: role === "warehouse",
        canFund: role === "funding",
      },
      { revision: r.revision, action, ...body },
    );
  }
  const d = await doc();
  if (!d.data.currentVersion) {
    const draft = {
      lines: d.data.source.map((p) => ({
        productId: p.id,
        unitPrice: p.estimatedUnit || "12.5",
        currency: "CNY",
      })),
      domestic: [
        {
          id: "LOCAL_FREE",
          supplier: "Supplier offers free domestic delivery",
          amount: "0",
          currency: "CNY",
        },
      ],
      note: "Synthetic local demonstration only. No supplier purchase or bank transfer was made.",
    };
    await act("buyer", "submit_costs", { draft, confirmed: true });
    await act("reviewer", "approve_costs", {
      note: "Synthetic preview: prices checked for demonstrating the process only.",
    });
    const b = (await doc()).data.budgets.at(-1);
    await act("funding", "record_funding", {
      amountRmb: b.totalRmb,
      reference: "LOCAL_DEMO_ONLY_NO_TRANSFER_2015",
    });
    const productId = d.data.source[0].id;
    await act("buyer", "add_shipment", {
      shipment: {
        supplier: "Local demo supplier",
        courier: "SF (demo)",
        tracking: "DEMO-2015-FIRST",
        items: [{ productId, quantity: d.data.source[0].quantity }],
      },
    });
    const first = (await doc()).data.shipments[0];
    const wanted = Number(d.data.source[0].quantity);
    await act("warehouse", "receive_items", {
      shipmentId: first.id,
      receipts: [
        {
          productId,
          received: String(wanted - 5),
          accepted: String(wanted - 5),
          matches: true,
          issue:
            "Local preview: five items missing from the first parcel. Replacement dispatch is expected.",
        },
      ],
    });
    await act("buyer", "add_shipment", {
      shipment: {
        supplier: "Local demo replacement",
        courier: "SF (demo)",
        tracking: "DEMO-2015-REPLACEMENT",
        items: [{ productId, quantity: "5" }],
      },
    });
    await act("warehouse", "measure", {
      measurements: {
        weightKg: "12.5",
        cbm: "0.08",
        note: "Synthetic preview measurement, subject to replacement receipt.",
      },
    });
  }

  const pending = "LOCAL_BUYER_ORDER_1";
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${pending} FOR UPDATE`;
    await ensureOperations(tx, pending);
  });
  const [pendingRow] =
    await db.$queryRaw`SELECT revision,data FROM procurement_operations WHERE pidOrder=${pending}`;
  let pendingDoc =
    typeof pendingRow.data === "string"
      ? JSON.parse(pendingRow.data)
      : pendingRow.data;
  if (!pendingDoc.currentVersion) {
    const draft = {
      lines: pendingDoc.source.map((p) => ({
        productId: p.id,
        unitPrice: p.estimatedUnit || "8.5",
        currency: "CNY",
      })),
      domestic: [
        {
          id: "LOCAL_TRANSPORT",
          supplier: "Local demo supplier delivery",
          amount: "35",
          currency: "CNY",
        },
      ],
      note: "Synthetic preview: confirmed supplier cost, no purchase yet.",
    };
    await store.act(
      pending,
      {
        pidUser: buyer,
        buyer: true,
        reviewer: false,
        warehouse: false,
        canFund: false,
      },
      {
        action: "submit_costs",
        revision: pendingRow.revision,
        draft,
        confirmed: true,
      },
    );
    const [after] =
      await db.$queryRaw`SELECT revision FROM procurement_operations WHERE pidOrder=${pending}`;
    await store.act(
      pending,
      {
        pidUser: reviewer,
        buyer: false,
        reviewer: true,
        warehouse: false,
        canFund: false,
      },
      {
        action: "approve_costs",
        revision: after.revision,
        note: "Local demonstration only. Approved budget is ready for the funding interface; no transfer has been made.",
      },
    );
  }
  console.log(
    "Local preview ready: Buyer, Reviewer, Warehouse and Funding accounts; one funded sample with a partial receipt and replacement. No real transfer, purchase or email.",
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
