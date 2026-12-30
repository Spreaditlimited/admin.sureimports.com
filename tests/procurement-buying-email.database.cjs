process.chdir(require("node:path").resolve(__dirname, ".."));
const { createRequire } = require("node:module"),
  req = createRequire(process.cwd() + "/package.json");
req("@next/env").loadEnvConfig(process.cwd(), true);
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = req("typescript"),
  { PrismaClient } = req("@prisma/client");
const u = new URL(process.env.DATABASE_URL);
assert(
  u.hostname === "127.0.0.1" &&
    u.port === "13317" &&
    u.pathname === "/sureimports_cms_preview",
);
const db = new PrismaClient(),
  cache = new Map(),
  sent = [];
let mode = "success";
const transport = {
  sendMail: async (message) => {
    if (mode === "safe-failure")
      throw Object.assign(new Error("Mock DNS failure"), { code: "EDNS" });
    if (mode === "ambiguous")
      throw Object.assign(new Error("Mock timeout after acceptance"), {
        code: "ETIMEDOUT",
      });
    sent.push(message);
    return { accepted: [message.to] };
  },
};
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
  )(result, (id) => {
    if (id === "@/lib/prisma") return { prisma: db };
    if (id === "@/lib/email/config/nodemailerConfig")
      return { default: transport };
    if (id.startsWith("@/")) return load(id.replace("@/", "") + ".ts");
    if (id.startsWith("."))
      return load(path.resolve(path.dirname(file), id + ".ts"));
    return req(id);
  });
  return result;
}
const { registerApprovedOrder, purchasingStore } = load(
    "lib/procurement/purchasing-store.ts",
  ),
  { dispatchBuyerEmails } = load("lib/procurement/buyer-email.ts");
const id = "QA_BUYER_EMAIL_TEST";
async function clean() {
  for (const table of [
    "procurement_operations_emails",
    "procurement_operation_events",
    "procurement_buyer_funding",
    "procurement_operations",
    "procurement_buyer_emails",
    "procurement_purchasing_events",
    "procurement_purchasing",
  ])
    await db.$executeRawUnsafe(`DELETE FROM ${table} WHERE pidOrder=?`, id);
  await db.products.deleteMany({ where: { pidOrder: id } });
  await db.orders.deleteMany({ where: { pidOrder: id } });
}
(async () => {
  await clean();
  await db.orders.create({
    data: { pidOrder: id, pidUser: "LOCAL_BUYER_CUSTOMER", status: "approved" },
  });
  await db.products.create({
    data: {
      pidProduct: id + "_PRODUCT",
      pidOrder: id,
      productName: "Travel flask",
      productQuantity: 20,
    },
  });
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${id} FOR UPDATE`;
    await registerApprovedOrder(tx, id, "LOCAL_REVIEWER_PREVIEW");
  });
  const jobs =
    await db.$queryRaw`SELECT * FROM procurement_buyer_emails WHERE pidOrder=${id}`;
  assert.equal(jobs.length, 2);
  // Notification processing remains safe in local development unless explicitly enabled.
  process.env.PROCUREMENT_BUYER_EMAILS_ENABLED = "true";
  await purchasingStore(db).act({
    pidOrder: id,
    actorId: "LOCAL_BUYER_SECOND",
    reviewer: false,
    action: "claim",
    revision: 0,
  });
  const results = await Promise.all([
    dispatchBuyerEmails(id),
    dispatchBuyerEmails(id),
  ]);
  assert.equal(sent.length, 2);
  assert.equal(
    results.reduce((n, r) => n + r.sent, 0),
    2,
  );
  assert(
    sent.every(
      (m) =>
        m.subject.includes("is ready to claim") &&
        m.html.includes("Travel flask") &&
        !m.html.includes("private-customer"),
    ),
  );
  assert(
    sent.every((m) =>
      m.html.includes("admin.sureimports.com/dashboard/procurement?pidOrder="),
    ),
  );
  await dispatchBuyerEmails(id);
  assert.equal(sent.length, 2);
  console.log(
    "PASS EMAIL: every eligible Buyer gets one operational email even after another Buyer claims; concurrent dispatch and repeated cron do not duplicate sends. Real transport is stubbed.",
  );
  await db.$executeRaw`UPDATE procurement_buyer_emails SET status='PENDING',availableAt=NOW(3),attempts=0 WHERE pidOrder=${id}`;
  mode = "safe-failure";
  await dispatchBuyerEmails(id);
  let rows =
    await db.$queryRaw`SELECT status,attempts,availableAt FROM procurement_buyer_emails WHERE pidOrder=${id}`;
  assert(
    rows.every(
      (r) =>
        r.status === "PENDING" &&
        r.attempts === 1 &&
        r.availableAt > new Date(),
    ),
  );
  await db.$executeRaw`UPDATE procurement_buyer_emails SET status='PENDING',availableAt=NOW(3) WHERE pidOrder=${id}`;
  mode = "ambiguous";
  await dispatchBuyerEmails(id);
  rows =
    await db.$queryRaw`SELECT status FROM procurement_buyer_emails WHERE pidOrder=${id}`;
  assert(rows.every((r) => r.status === "REVIEW_REQUIRED"));
  console.log(
    "PASS EMAIL: known pre-send failures schedule a retry; ambiguous acceptance requires review rather than duplicate delivery.",
  );
  await clean();
})()
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    await clean();
  })
  .finally(() => db.$disconnect());
