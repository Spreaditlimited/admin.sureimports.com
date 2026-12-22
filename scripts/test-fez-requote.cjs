const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
const root = path.resolve(__dirname, ".."),
  ts = require(root + "/node_modules/typescript"),
  { Prisma } = require(root + "/node_modules/@prisma/client");
class ShopDeliveryError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const ref = "DELIVERY-00000000-0000-0000-0000-000000000001",
  draft = {
    reference: ref,
    relatedReference: null,
    createdAt: new Date("2026-12-22T05:40:00Z"),
    sourceType: null,
    sourceId: null,
  };
let job,
  writes = [],
  recent = false;
const db = {
  $transaction: (fn) => fn(db),
  $queryRaw: async (query) => {
    const sql = Array.isArray(query) ? query.join("?") : query.sql;
    if (sql.includes("FROM admin")) return [{ pidUser: "operator" }];
    if (sql.includes("FROM shop_fez_events"))
      return recent ? [{ id: "recent" }] : [];
    if (sql.includes("FROM fez_deliveries")) return [draft];
    if (sql.includes("FROM shop_fez_jobs")) return [job];
    throw Error(sql);
  },
  $executeRaw: async (strings, ...args) => {
    writes.push({ sql: strings.join("?"), args });
    return 1;
  },
};
const noop = () => {};
const mocks = {
  "@prisma/client": { Prisma },
  "node:crypto": require("node:crypto"),
  "../shop/devices": { assertPhoneImeis: noop },
  "./tracking-link": { customerTrackingUrl: noop, validDeliveryEmail: noop },
  "./delivery-notifications": { queueDeliveryNotice: noop },
  "./delivery-email-template": { deliveryNoticeStatus: noop },
  "./linked-orders": { linkedDeliveryOrder: noop },
  "./shop-policy": {
    ShopDeliveryError,
    deliveryText: (v) => v,
    shopBookingEnabled: () => true,
  },
};
const guard = { exports: {}, require: (id) => mocks[id] };
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync(root + "/lib/fez/quote-guard.ts", "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
  guard,
);
mocks["./quote-guard"] = guard.exports;
const context = {
  exports: {},
  require: (id) => {
    assert.ok(mocks[id], id);
    return mocks[id];
  },
  process,
  Date,
};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync(root + "/lib/fez/shop-store.ts", "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
  context,
);
const store = context.exports.shopDeliveryStore(db, {
  FEZ_DELIVERIES_ENABLED: "1",
});
(async () => {
  const order = await context.exports.deliveryOrder(db, ref);
  const reset = () => {
    job = {
      id: "job",
      orderId: ref,
      status: "QUOTED",
      orderHash: order.hash,
      attemptedAt: null,
      trackingId: null,
      quoteExpiresAt: new Date("2026-12-22T06:13:40Z"),
    };
    writes = [];
    recent = false;
  };
  reset();
  await assert.rejects(
    store.change(ref, "operator", true, {
      action: "book",
      jobId: "job",
      authoriseCharge: true,
      confirmedParcel: true,
      authorizedTotalMinor: 705000,
    }),
    (e) => e.status === 409 && e.message.includes("current Fez quote"),
  );
  assert.equal(writes.length, 0);
  console.log("PASS expired quote cannot book or debit");
  reset();
  await store.change(ref, "operator", false, {
    action: "requote",
    jobId: "job",
  });
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /status='QUOTE_QUEUED'/);
  assert.match(writes[0].sql, /authorizedBy=NULL/);
  assert.ok(writes[1].args.includes("QUOTE_RENEWED"));
  assert.ok(!writes.some((w) => w.sql.includes("BOOK_QUEUED")));
  console.log(
    "PASS renew same request clears old approval and records audit without booking",
  );
  for (const state of [
    "BOOKED",
    "BOOKING",
    "BOOK_QUEUED",
    "UNCERTAIN",
    "CANCELLED",
  ]) {
    reset();
    job.status = state;
    await assert.rejects(
      store.change(ref, "operator", true, { action: "requote", jobId: "job" }),
      (e) => e.status === 409,
    );
    assert.equal(writes.length, 0);
  }
  console.log(
    "PASS cannot renew booked, queued, uncertain or cancelled requests",
  );
  for (const extra of [{ attemptedAt: new Date() }, { trackingId: "TRACK" }]) {
    reset();
    Object.assign(job, extra);
    await assert.rejects(
      store.change(ref, "operator", true, { action: "requote", jobId: "job" }),
      (e) => e.status === 409,
    );
    assert.equal(writes.length, 0);
  }
  console.log("PASS carrier-attempted requests cannot be re-quoted");
  reset();
  job.orderHash = "changed";
  await assert.rejects(
    store.change(ref, "operator", true, { action: "requote", jobId: "job" }),
    (e) => e.status === 409,
  );
  assert.equal(writes.length, 0);
  console.log("PASS changed order requires review");
  reset();
  recent = true;
  await assert.rejects(
    store.change(ref, "operator", true, { action: "requote", jobId: "job" }),
    (e) => e.status === 429,
  );
  assert.equal(writes.length, 0);
  console.log("PASS repeat quote requests are rate limited");
  reset();
  job.quoteExpiresAt = new Date(Date.now() + 600000);
  recent = true;
  await store.change(ref, "operator", false, {
    action: "requote",
    jobId: "job",
  });
  assert.equal(writes.length, 0);
  console.log("PASS fresh quote is reused without contacting carrier");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
