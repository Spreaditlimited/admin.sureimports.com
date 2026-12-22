const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  vm = require("node:vm"),
  crypto = require("node:crypto"),
  { parseEnv } = require("node:util");
const root = path.resolve(__dirname, "..");
const env = parseEnv(fs.readFileSync(root + "/.env.development.local", "utf8")),
  url = new URL(env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "13317");
assert.equal(url.pathname, "/sureimports_cms_preview");
const { PrismaClient, Prisma } = require(root + "/node_modules/@prisma/client"),
  ts = require(root + "/node_modules/typescript");
const db = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
const actor = "QA_DELIVERY_GUARD_" + crypto.randomUUID().slice(0, 8);
let jobId;
class ShopDeliveryError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const compile = (file, mocks, extra = {}) => {
  const c = {
    exports: {},
    require: (id) => {
      assert.ok(mocks[id], id);
      return mocks[id];
    },
    ...extra,
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(root + "/" + file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    c,
  );
  return c.exports;
};
const guards = compile("lib/fez/quote-guard.ts", {
  "./shop-policy": { ShopDeliveryError },
});
const route = compile(
  "app/api/deliveries/route.ts",
  {
    "@/lib/fez/quote-guard": guards,
    "node:crypto": crypto,
    "@prisma/client": { Prisma },
    "@/lib/prisma": { prisma: db },
    "@/app/api/_lib/adminAccess": {
      requireAdminServiceAccess: async () => ({
        ok: true,
        admin: { pidUser: actor },
      }),
    },
    "@/lib/activity/route": {
      withAdminActivity: (_p, fn) => fn,
      describeActivity: () => {},
    },
    "@/lib/fez/shop-policy": { ShopDeliveryError },
    "@/lib/fez/shop-store": { shopDeliveryStore: () => {} },
    "@/lib/fez/linked-orders": {
      linkedDeliveryOrder: () => {},
      deliverySourceService: () => {},
    },
  },
  {
    Response,
    Request,
    URL,
    TextDecoder,
    process: { env: { FEZ_DELIVERIES_ENABLED: "1" } },
  },
);
const request = () =>
  route.POST(
    new Request("http://localhost/api/deliveries", {
      method: "POST",
      headers: { origin: "http://localhost" },
      body: JSON.stringify({ sourceType: "DIRECT" }),
    }),
  );
(async () => {
  await db.admin.create({
    data: {
      pidUser: actor,
      userFirstname: "Synthetic guard test",
      userLastname: "Local only",
      userEmail: actor + "@example.invalid",
      userStatus: "L2",
    },
  });
  const responses = await Promise.all(
    Array.from({ length: 8 }, () => request()),
  );
  assert(responses.every((r) => r.status === 200));
  const payloads = await Promise.all(responses.map((r) => r.json()));
  assert.equal(new Set(payloads.map((p) => p.reference)).size, 1);
  assert.equal(payloads.filter((p) => !p.resumed).length, 1);
  const drafts =
    await db.$queryRaw`SELECT * FROM fez_deliveries WHERE createdBy=${actor}`;
  assert.equal(drafts.length, 1);
  console.log(
    "PASS 8 concurrent starts create one draft and resume it 7 times",
  );
  jobId = crypto.randomUUID();
  const ref = drafts[0].reference,
    hash = "a".repeat(64);
  await db.$executeRaw`INSERT INTO shop_fez_jobs(id,orderId,activeKey,requestKey,requestHash,orderHash,reference,status,input,createdBy) VALUES(${jobId},${ref},${ref},'guard-fixture',${hash},${hash},${"QA-" + jobId},'QUOTED','{}',${actor})`;
  const after = await request();
  assert.equal(after.status, 200);
  assert.notEqual((await after.json()).reference, ref);
  console.log("PASS completed draft with a saved quote is never overwritten");
  const reserve = () =>
    db.$transaction(async (tx) => {
      await guards.lockDeliveryAdmin(tx, actor);
      await guards.enforceQuoteCooldown(tx, actor);
      await tx.$executeRaw`INSERT INTO shop_fez_events(id,jobId,actorId,kind,body) VALUES(${crypto.randomUUID()},${jobId},${actor},'QUOTE_REQUESTED','Local concurrency fixture; no carrier call')`;
    });
  const attempts = await Promise.allSettled([reserve(), reserve(), reserve()]);
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
  assert(
    attempts
      .filter((r) => r.status === "rejected")
      .every((r) => r.reason.status === 429),
  );
  console.log(
    "PASS concurrent quote attempts admit one and reject two with 429",
  );
  await db.$executeRaw`UPDATE shop_fez_events SET createdAt=DATE_SUB(NOW(3),INTERVAL 61 SECOND) WHERE actorId=${actor}`;
  await reserve();
  console.log("PASS quote requests resume after the 60-second cooldown");
  await db.$executeRaw`UPDATE shop_fez_events SET createdAt=DATE_SUB(NOW(3),INTERVAL 61 SECOND) WHERE actorId=${actor}`;
  const storeModule = compile(
    "lib/fez/shop-store.ts",
    {
      "./quote-guard": guards,
      "@prisma/client": { Prisma },
      "node:crypto": crypto,
      "../shop/devices": { assertPhoneImeis: () => {} },
      "./tracking-link": {
        customerTrackingUrl: () => {},
        validDeliveryEmail: () => true,
      },
      "./delivery-notifications": { queueDeliveryNotice: () => {} },
      "./delivery-email-template": { deliveryNoticeStatus: () => {} },
      "./linked-orders": { linkedDeliveryOrder: () => {} },
      "./shop-policy": {
        ShopDeliveryError,
        shopParcel: (x) => x,
        deliveryText: (x) => x,
        shopBookingEnabled: () => true,
      },
    },
    { process, Date },
  );
  const store = storeModule.shopDeliveryStore(db, {
    FEZ_DELIVERIES_ENABLED: "1",
  });
  const next = (
    await db.$queryRaw`SELECT reference FROM fez_deliveries WHERE createdBy=${actor} AND reference<>${ref}`
  )[0].reference;
  const contact = {
      name: "Local fixture",
      phone: "08000000000",
      address: "Fixture address",
      city: "Lagos",
      state: "Lagos",
      email: "",
    },
    parcel = {
      pickup: contact,
      recipient: contact,
      weightKg: 2,
      valueMinor: 8000000,
      description: "Local fixture parcel",
      instructions: "",
    };
  const quotes = await Promise.all(
    ["key-one", "key-two", "key-three"].map((requestKey) =>
      store.change(next, actor, false, { action: "quote", requestKey, parcel }),
    ),
  );
  assert.equal(new Set(quotes.map((q) => q.id)).size, 1);
  const [{ total }] =
    await db.$queryRaw`SELECT COUNT(*) total FROM shop_fez_jobs WHERE orderId=${next}`;
  assert.equal(Number(total), 1);
  console.log(
    "PASS concurrent quote clicks with different keys reuse the same request",
  );
  const extra = (await (await request()).json()).reference;
  await assert.rejects(
    store.change(extra, actor, false, {
      action: "quote",
      requestKey: "duplicate-parcel",
      parcel,
    }),
    (e) =>
      e.status === 409 && e.message.includes("already has a delivery request"),
  );
  console.log("PASS duplicate parcel on a different draft is blocked");
  await assert.rejects(
    store.change(extra, actor, false, {
      action: "quote",
      requestKey: "other-parcel",
      parcel: { ...parcel, description: "Another parcel" },
    }),
    (e) => e.status === 429,
  );
  console.log("PASS rapid fresh quote for another parcel is rate limited");
  console.log("No production changes, carrier requests, bookings or debits.");
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$executeRaw`DELETE e FROM shop_fez_events e JOIN shop_fez_jobs j ON j.id=e.jobId WHERE j.createdBy=${actor}`;
    await db.$executeRaw`DELETE FROM shop_fez_jobs WHERE createdBy=${actor}`;
    await db.$executeRaw`DELETE FROM fez_deliveries WHERE createdBy=${actor}`;
    await db.admin.deleteMany({ where: { pidUser: actor } });
    await db.$disconnect();
  });
