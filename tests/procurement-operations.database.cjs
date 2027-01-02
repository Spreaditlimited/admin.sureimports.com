// Integration tests use only the isolated local preview; outbound mail is never sent.
require("@next/env").loadEnvConfig(process.cwd(), true);
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript"),
  { PrismaClient } = require("@prisma/client");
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
      : require(id),
  );
  return result;
}
const { operationsStore, verifiedShippingActuals } = load(
    "lib/procurement/operations-store.ts",
  ),
  { purchasingStore, registerApprovedOrder, syncPurchasingStage } = load(
    "lib/procurement/purchasing-store.ts",
  ),
  { releaseBuyerAssignments } = load("lib/procurement/revoke-buyer.ts");
const store = operationsStore(db),
  purchasing = purchasingStore(db),
  prefix = "QA_OPS_",
  customer = prefix + "CUSTOMER",
  order = prefix + "ORDER",
  second = prefix + "REVISIONS";
const ids = {
  buyer: prefix + "BUYER",
  reviewer: prefix + "REVIEWER",
  warehouse: prefix + "WAREHOUSE",
  funding: prefix + "FUNDING",
  other: prefix + "OTHER",
};
const actor = (role) => ({
  pidUser: ids[role],
  buyer: role === "buyer" || role === "other",
  reviewer: role === "reviewer",
  warehouse: role === "warehouse",
  canFund: role === "funding",
});
async function record(id = order) {
  const [r] =
    await db.$queryRaw`SELECT * FROM procurement_operations WHERE pidOrder=${id}`;
  return {
    ...r,
    data: typeof r.data === "string" ? JSON.parse(r.data) : r.data,
  };
}
async function act(role, action, body = {}, id = order) {
  const r = await record(id);
  return store.act(id, actor(role), { revision: r.revision, action, ...body });
}
async function purchaseAct(role, action, extra = {}, id = order) {
  const [p] =
    await db.$queryRaw`SELECT revision FROM procurement_purchasing WHERE pidOrder=${id}`;
  return purchasing.act({
    pidOrder: id,
    actorId: ids[role],
    reviewer: role === "reviewer",
    revision: p.revision,
    action,
    ...extra,
  });
}
async function cleanup() {
  for (const table of [
    "procurement_operations_emails",
    "procurement_operation_events",
    "procurement_buyer_funding",
    "procurement_operations",
    "procurement_buyer_emails",
    "procurement_purchasing_events",
    "procurement_purchasing",
  ])
    await db.$executeRawUnsafe(
      `DELETE FROM ${table} WHERE pidOrder LIKE 'QA_OPS_%'`,
    );
  const warehouseRows =
    await db.$queryRaw`SELECT id FROM warehouse_workspaces WHERE originKind='PROCUREMENT' AND originId LIKE 'QA_OPS_%'`;
  for (const row of warehouseRows) {
    await db.$executeRaw`DELETE FROM warehouse_notifications WHERE workspaceId=${row.id}`;
    await db.$executeRaw`DELETE FROM warehouse_events WHERE workspaceId=${row.id}`;
    await db.$executeRaw`DELETE FROM warehouse_workspaces WHERE id=${row.id}`;
  }
  await db.messages.deleteMany({ where: { pidOrder: { startsWith: prefix } } });
  await db.products.deleteMany({ where: { pidOrder: { startsWith: prefix } } });
  await db.orders.deleteMany({ where: { pidOrder: { startsWith: prefix } } });
  await db.admin_permissions.deleteMany({
    where: { pidUser: { startsWith: prefix } },
  });
  await db.admin.deleteMany({ where: { pidUser: { startsWith: prefix } } });
  await db.users.deleteMany({ where: { pidUser: customer } });
}
let originalRate;
(async () => {
  await cleanup();
  const [settings] =
    await db.$queryRaw`SELECT exYuanToDollar FROM exchange_rate WHERE id=1`;
  assert(settings, "Local financial settings missing.");
  originalRate = settings.exYuanToDollar;
  await db.$executeRaw`UPDATE exchange_rate SET exYuanToDollar=7 WHERE id=1`;
  for (const [role, pid] of Object.entries(ids)) {
    await db.admin.create({
      data: {
        pidUser: pid,
        userEmail: pid.toLowerCase() + "@example.invalid",
        userFirstname: "Local",
        userLastname: role,
        userStatus: "L2",
      },
    });
    await db.admin_permissions.create({
      data: {
        pidPermission: pid,
        pidUser: pid,
        serviceKey:
          role === "buyer" || role === "other"
            ? "procurement_buying"
            : role === "reviewer"
              ? "procurement"
              : role === "warehouse"
                ? "procurement_warehouse"
                : "procurement_funding",
        canView: true,
        canEdit: true,
      },
    });
  }
  await db.users.create({
    data: {
      pidUser: customer,
      userEmail: "qa-ops-private@example.invalid",
      userFirstname: "Private",
      userLastname: "Customer",
    },
  });
  for (const id of [order, second]) {
    await db.orders.create({
      data: {
        pidOrder: id,
        pidUser: customer,
        status: "approved",
        currencyType: "CNY",
        pidAdmin: ids.reviewer,
        orderTotalCost: "100",
        orderShippingCost: "30",
        shippingMeasurementUnit: "KG",
        shippingPricingVersion: 2,
        shippingRateSnapshot: 14,
        shippingRateCurrency: "USD",
        exchangeRate1: "1600",
        exchangeRate2: "7",
        exchangeRate3: "230",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await db.products.createMany({
      data: [
        {
          pidProduct: id + "_P1",
          pidOrder: id,
          productName: "Black drink bottle",
          productInfo: "Two black, exact model A",
          productQuantity: 2,
          productPrice: 95,
          productCategory: "OTHER",
        },
        {
          pidProduct: id + "_P2",
          pidOrder: id,
          productName: "White cable",
          productInfo: "Three white, exact connector B",
          productQuantity: 3,
          productPrice: 60,
          productCategory: "OTHER",
        },
      ],
    });
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${id} FOR UPDATE`;
      await registerApprovedOrder(tx, id, ids.reviewer, false);
    });
    await purchaseAct("buyer", "claim", {}, id);
  }
  const original = await db.orders.findUnique({
    where: { pidOrder: order },
    select: { orderTotalCost: true, orderShippingCost: true },
  });
  const draft = (id) => ({
    lines: [
      { productId: id + "_P1", unitPrice: "100", currency: "CNY" },
      { productId: id + "_P2", unitPrice: "10", currency: "USD" },
    ],
    domestic: [
      {
        id: "FREE",
        supplier: "Both suppliers offer free delivery",
        amount: "0",
        currency: "CNY",
      },
    ],
    note: "Prices checked with suppliers.",
  });
  const partial = draft(order);
  partial.lines[1].unitPrice = "";
  await act("buyer", "save_costs", { draft: partial });
  await assert.rejects(
    () =>
      act("warehouse", "submit_costs", {
        draft: draft(order),
        confirmed: true,
      }),
    /not assigned/,
  );
  await act("buyer", "submit_costs", { draft: draft(order), confirmed: true });
  let r = await record();
  assert.equal(r.data.budgets[0].totalRmb, "430.50");
  assert.equal(r.data.budgets[0].buyerFeeRmb, "20.50");
  await db.$executeRaw`UPDATE exchange_rate SET exYuanToDollar=8 WHERE id=1`;
  await act("reviewer", "approve_costs", {
    note: "Confirmed supplier prices. Domestic delivery is free; internal budget approved.",
  });
  r = await record();
  assert.equal(r.data.budgets[0].cnyPerUsd, "7");
  assert.equal(r.data.budgets[0].totalRmb, "430.50");
  await assert.rejects(
    () =>
      act("buyer", "record_funding", { amountRmb: "430.50", reference: "NO" }),
    /not assigned/,
  );
  await assert.rejects(
    () =>
      act("reviewer", "record_funding", {
        amountRmb: "430.50",
        reference: "NO",
      }),
    /not assigned/,
  );
  await act("funding", "record_funding", {
    amountRmb: "200.00",
    reference: "OPS_BANK_1",
  });
  await act("funding", "record_funding", {
    amountRmb: "230.50",
    reference: "OPS_BANK_2",
  });
  await assert.rejects(
    () =>
      act("funding", "record_funding", {
        amountRmb: "230.50",
        reference: "OPS_BANK_2",
      }),
    /exceeds|already/,
  );
  await assert.rejects(
    () => purchaseAct("reviewer", "handover"),
    /Warehouse Manager/,
  );
  await assert.rejects(
    () => purchaseAct("reviewer", "release", { note: "Cannot bypass funding" }),
    /warehouse verification/,
  );
  await assert.rejects(
    () => purchaseAct("reviewer", "assign", { buyerId: ids.other }),
    /warehouse verification/,
  );
  await assert.rejects(
    () =>
      db.$transaction((tx) =>
        syncPurchasingStage(tx, order, "pay-for-shipping", ids.reviewer),
      ),
    /warehouse/,
  );
  console.log(
    "PASS: mixed-currency actuals, zero delivery, product-only 5%, immutable submitted FX, separate funding authority, no duplicate disbursement and no reviewer/shipping bypass.",
  );
  const p1 = order + "_P1",
    p2 = order + "_P2";
  await act("buyer", "add_shipment", {
    shipment: {
      courier: "SF",
      tracking: "SF_001",
      items: [
        { productId: p1, quantity: "2" },
        { productId: p2, quantity: "2" },
      ],
    },
  });
  await act("buyer", "add_shipment", {
    shipment: {
      courier: "YTO",
      tracking: "YTO_002",
      items: [{ productId: p2, quantity: "1" }],
    },
  });
  r = await record();
  assert.equal(r.data.shipments.length, 2);
  assert.equal(r.data.shipments[0].supplier, "Supplier parcel");
  assert.equal(r.data.shipments[0].dispatchedAt, "");
  const s1 = r.data.shipments[0].id,
    s2 = r.data.shipments[1].id;
  await assert.rejects(
    () => act("buyer", "receive_items", { shipmentId: s1, receipts: [] }),
    /not assigned/,
  );
  await act("warehouse", "receive_items", {
    shipmentId: s1,
    receipts: [
      {
        productId: p1,
        received: "2",
        accepted: "1",
        matches: true,
        issue: "One bottle is the wrong colour.",
      },
      { productId: p2, received: "2", accepted: "2", matches: true, issue: "" },
    ],
  });
  await act("warehouse", "measure", {
    measurements: {
      weightKg: "2.5",
      cbm: "0.02",
      note: "Packed and weighed in China.",
      extraCharges: [
        {
          id: "CRATE",
          reason: "Protective crate requested by customer",
          amountRmb: "20.00",
        },
      ],
    },
  });
  await assert.rejects(
    () => act("warehouse", "verify_warehouse", { confirmed: true }),
    /receipt check|issues|quantity/,
  );
  await act("buyer", "add_shipment", {
    shipment: {
      supplier: "Supplier 1 replacement",
      courier: "SF",
      tracking: "SF_003",
      items: [{ productId: p1, quantity: "1" }],
    },
  });
  r = await record();
  const s3 = r.data.shipments[2].id;
  await act("warehouse", "receive_items", {
    shipmentId: s2,
    receipts: [
      { productId: p2, received: "1", accepted: "1", matches: true, issue: "" },
    ],
  });
  await act("warehouse", "receive_items", {
    shipmentId: s3,
    receipts: [
      { productId: p1, received: "1", accepted: "1", matches: true, issue: "" },
    ],
  });
  await assert.rejects(
    () => act("warehouse", "verify_warehouse", { confirmed: true }),
    /issues/,
  );
  await act("warehouse", "resolve_issue", {
    shipmentId: s1,
    productId: p1,
    note: "Correct black replacement received and checked against model A.",
  });
  await assert.rejects(
    () => act("warehouse", "verify_warehouse", { confirmed: true }),
    /customer receipt review/,
  );
  const [workspace] =
    await db.$queryRaw`SELECT id,data FROM warehouse_workspaces WHERE originKind='PROCUREMENT' AND originId=${order}`;
  const warehouse = JSON.parse(workspace.data);
  for (const receipt of warehouse.receipts) {
    receipt.published = true;
    receipt.review = {
      state: "CONFIRMED",
      revision: receipt.revision,
      by: customer,
      at: new Date().toISOString(),
    };
  }
  await db.$executeRaw`UPDATE warehouse_workspaces SET data=${JSON.stringify(warehouse)} WHERE id=${workspace.id}`;
  // Exercise alternative shipping modes in real transactions, then roll each back.
  // The normal KG case below commits, so fixture and transaction behaviour are both covered.
  for (const variant of ["CBM", "DEVICE", "SPLIT"]) {
    const rollback = new Error("INTENTIONAL_VARIANT_ROLLBACK");
    await assert.rejects(
      db.$transaction(
        async (tx) => {
          const fork = structuredClone((await record()).data);
          fork.measurements.extraCharges = [];
          if (variant === "CBM") {
            fork.billableUnit = "CBM";
            fork.measurements.billable = "0.02";
          }
          if (variant === "DEVICE") {
            fork.deviceOnly = true;
            fork.mixedDevices = false;
            fork.measurements.billable = "0";
          }
          await tx.$executeRaw`UPDATE procurement_operations SET data=${JSON.stringify(fork)} WHERE pidOrder=${order}`;
          if (variant === "SPLIT") {
            const split = structuredClone(warehouse);
            split.dispatches = [
              {
                id: "QA_SPLIT_AIR",
                state: "DRAFT",
                method: "AIR",
                allocations: [],
              },
              {
                id: "QA_SPLIT_SEA",
                state: "DRAFT",
                method: "SEA",
                allocations: [],
              },
            ];
            await tx.$executeRaw`UPDATE warehouse_workspaces SET data=${JSON.stringify(split)} WHERE id=${workspace.id}`;
          }
          const current = await record();
          const result = await operationsStore({
            $transaction: (fn) => fn(tx),
          }).act(order, actor("warehouse"), {
            action: "verify_warehouse",
            revision: current.revision,
            confirmed: true,
          });
          const [advanced] =
            await tx.$queryRaw`SELECT status,orderWeight FROM orders WHERE pidOrder=${order}`;
          assert.equal(
            result.shippingMode,
            variant === "SPLIT" ? "WAREHOUSE" : "STANDARD",
          );
          assert.equal(
            advanced.status,
            variant === "SPLIT" ? "approved" : "pay-for-shipping",
          );
          if (variant !== "SPLIT")
            assert.equal(
              advanced.orderWeight,
              variant === "CBM" ? "0.02" : "0",
            );
          throw rollback;
        },
        { timeout: 20000 },
      ),
      (error) => error === rollback,
    );
    assert.equal(
      (await db.orders.findUnique({ where: { pidOrder: order } })).status,
      "approved",
    );
  }
  console.log(
    "PASS: CBM and fixed-device actuals auto-advance correctly; separate air/sea plans avoid a duplicate single-route bill.",
  );
  const beforeSlots =
    await db.$queryRaw`SELECT COUNT(*) n FROM procurement_purchasing WHERE buyerId=${ids.buyer} AND state='ACTIVE'`;
  await act("warehouse", "verify_warehouse", {
    confirmed: true,
    note: "All quantities match the original order. Goods ready for shipping.",
  });
  const [verified] =
    await db.$queryRaw`SELECT state,buyerId FROM procurement_purchasing WHERE pidOrder=${order}`;
  assert.equal(verified.state, "HANDOVER");
  const readyOrder = await db.orders.findUnique({ where: { pidOrder: order } });
  assert.equal(readyOrder.status, "pay-for-shipping");
  assert.equal(readyOrder.additionalCost, "20.00");
  assert.match(readyOrder.additionalCostDescription, /Protective crate/);
  const [notice] =
    await db.$queryRaw`SELECT COUNT(*) n FROM warehouse_notifications n JOIN warehouse_events e ON e.id=n.eventId WHERE e.workspaceId=${workspace.id} AND e.action='procurement_shipping_ready' AND n.recipientKind='CUSTOMER'`;
  assert.equal(Number(notice.n), 1);
  await assert.rejects(
    () => act("warehouse", "verify_warehouse", { confirmed: true }),
    /locked/,
  );
  assert.equal(verified.buyerId, ids.buyer);
  const afterSlots =
    await db.$queryRaw`SELECT COUNT(*) n FROM procurement_purchasing WHERE buyerId=${ids.buyer} AND state='ACTIVE'`;
  assert.equal(afterSlots[0].n, beforeSlots[0].n - BigInt(1));
  const actuals = await db.$transaction((tx) =>
    verifiedShippingActuals(tx, order),
  );
  assert.equal(actuals.domesticRmb, "0.00");
  assert.equal(actuals.billable, "2.5");
  await db.$transaction((tx) =>
    syncPurchasingStage(tx, order, "pay-for-shipping", ids.reviewer),
  );

  // Exercise the actual status handler: browser-supplied replacements must never override the warehouse records.
  const nextServer = require("next/server"),
    statusExports = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(
      fs.readFileSync("app/api/status-processing/procurement/route.ts", "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
  )(statusExports, (name) => {
    if (name === "next/server") return { ...nextServer, after: () => {} };
    if (name === "@/lib/prisma") return { prisma: db };
    if (name === "@/lib/warehouse/legacy-gates")
      return load("lib/warehouse/legacy-gates.ts");
    if (name === "@/lib/activity/route")
      return { withAdminActivity: (_path, handler) => handler };
    if (name === "@/app/api/_lib/adminAccess")
      return {
        requireAdminServiceAccess: async () => ({
          ok: true,
          admin: { pidUser: ids.reviewer },
        }),
      };
    if (name === "@/lib/procurement/purchasing-store")
      return load("lib/procurement/purchasing-store.ts");
    if (name === "@/lib/procurement/operations-store")
      return load("lib/procurement/operations-store.ts");
    if (name === "@/lib/procurement/operations-policy")
      return load("lib/procurement/operations-policy.ts");
    if (name === "@/lib/procurement/cancellation-policy")
      return load("lib/procurement/cancellation-policy.ts");
    if (name === "@/lib/procurement/orderLifecycle")
      return {
        getProcurementOrderLifecycle: async () => ({
          deviceShipping: { enabled: false, otherLines: 2 },
        }),
      };
    if (name === "@/lib/procurement/manualBankPayment")
      return { reconcileManualProcurementBankPayment: async () => {} };
    if (name === "@/lib/notifications/whatsappTemplate")
      return { sendApprovedWhatsAppStatusTemplate: async () => {} };
    if (name.startsWith("@/")) return { default: async () => {} };
    return require(name);
  });
  const form = new FormData();
  for (const [key, value] of Object.entries({
    pidOrder: order,
    pidUser: customer,
    currentStatus: "approved",
    newStatus: "pay-for-shipping",
    pidMessage: "QA_OPS_MESSAGE_" + Date.now(),
    message: "Local shipping integration test",
    actualWeight: "9999",
    actualDomesticShippingCost: "9999",
  }))
    form.set(key, value);
  const response = await statusExports.POST(
    new Request("http://localhost:3025/api/status-processing/procurement", {
      method: "POST",
      headers: { origin: "http://localhost:3025" },
      body: form,
    }),
  );
  assert.equal(
    response.status,
    409,
    "The old reviewer request is stale after automatic warehouse handover",
  );
  const shipped = await db.orders.findUnique({
    where: { pidOrder: order },
    select: { status: true, orderWeight: true, shippingCost1: true },
  });
  assert.equal(shipped.status, "pay-for-shipping");
  assert.equal(shipped.orderWeight, "2.5");
  assert.equal(shipped.shippingCost1, "0.00");
  console.log(
    "PASS SHIPPING: warehouse sign-off automatically advances the order, records charges, queues one customer notice, releases capacity and rejects repeated or stale reviewer updates. Outbound transports are stubbed.",
  );
  assert.deepEqual(
    await db.orders.findUnique({
      where: { pidOrder: order },
      select: { orderTotalCost: true, orderShippingCost: true },
    }),
    original,
  );
  console.log(
    "PASS: split dispatches, wrong-colour receipt, replacement quantities, issue resolution and packed measurement all gate final warehouse verification; only warehouse sign-off frees the slot; original paid values remain unchanged.",
  );
  await db.$executeRaw`UPDATE exchange_rate SET exYuanToDollar=7 WHERE id=1`;
  await act(
    "buyer",
    "submit_costs",
    { draft: draft(second), confirmed: true },
    second,
  );
  await act(
    "reviewer",
    "approve_costs",
    { note: "First budget confirmed" },
    second,
  );
  await act(
    "funding",
    "record_funding",
    { amountRmb: "430.50", reference: "REV_BANK_1" },
    second,
  );
  await act(
    "reviewer",
    "request_changes",
    { note: "Supplier reduced both prices after checking." },
    second,
  );
  const lower = draft(second);
  lower.lines[0].unitPrice = "50";
  lower.lines[1].unitPrice = "5";
  await act("buyer", "submit_costs", { draft: lower, confirmed: true }, second);
  await act(
    "reviewer",
    "approve_costs",
    { note: "Reduced budget confirmed; recover the surplus." },
    second,
  );
  r = await record(second);
  assert.equal(r.data.budgets.length, 2);
  assert.equal(r.fundingState, "RETURN_DUE");
  assert.equal(r.data.budgets[0].totalRmb, "430.50");
  await act(
    "funding",
    "record_return",
    { amountRmb: "215.25", reference: "REV_RETURN_1" },
    second,
  );
  assert.equal((await record(second)).fundingState, "FUNDED");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidUser FROM admin WHERE pidUser=${ids.buyer} FOR UPDATE`;
    await releaseBuyerAssignments(tx, ids.buyer, ids.reviewer);
    await tx.admin_permissions.deleteMany({ where: { pidUser: ids.buyer } });
  });
  const [held] =
    await db.$queryRaw`SELECT state,buyerId FROM procurement_purchasing WHERE pidOrder=${second}`;
  assert.equal(held.state, "ACTIVE");
  assert.equal(held.buyerId, ids.buyer);
  console.log(
    "PASS: immutable costing revisions, surplus returned in RMB, and access revocation retains responsibility for funded goods rather than reopening them for duplicate purchasing.",
  );
  await cleanup();
})()
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    await cleanup();
  })
  .finally(async () => {
    if (originalRate !== undefined)
      await db.$executeRaw`UPDATE exchange_rate SET exYuanToDollar=${originalRate} WHERE id=1`;
    await db.$disconnect();
  });
