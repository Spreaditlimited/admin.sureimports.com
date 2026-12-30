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
const db = new PrismaClient();
const id = "QA_BUYER_APPROVAL_ROUTE",
  callbacks = [],
  mail = [],
  cache = new Map();
let allow = true;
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
  )(result, (name) => {
    if (name === "next/server")
      return { ...req(name), after: (fn) => callbacks.push(fn) };
    if (name === "@/lib/prisma") return { prisma: db };
    if (name === "@/lib/activity/route")
      return { withAdminActivity: (_path, handler) => handler };
    if (name === "@/app/api/_lib/adminAccess")
      return {
        requireAdminServiceAccess: async () =>
          allow
            ? { ok: true, admin: { pidUser: "LOCAL_REVIEWER_PREVIEW" } }
            : {
                ok: false,
                response: Response.json(
                  { message: "Forbidden" },
                  { status: 403 },
                ),
              },
      };
    if (name === "@/lib/email/xMail2")
      return { default: async (m) => mail.push(m) };
    if (name === "@/lib/notifications/whatsappTemplate")
      return { sendApprovedWhatsAppStatusTemplate: async () => {} };
    if (name === "@/lib/procurement/manualBankPayment")
      return { reconcileManualProcurementBankPayment: async () => {} };
    if (name === "@/lib/procurement/reviewEmail")
      return { dispatchProcurementReviewEmails: async () => {} };
    if (name === "@/lib/procurement/buyer-email")
      return { dispatchBuyerEmails: async () => {} };
    if (name === "@/lib/procurement/orderLifecycle")
      return {
        getProcurementOrderLifecycle: async () => {
          throw Error("Unexpected shipping calculation during approval");
        },
      };
    if (
      name === "@/lib/procurement/purchasing-store" ||
      name === "@/lib/procurement/cancellation-policy"
    )
      return load(name.replace("@/", "") + ".ts");
    if (name.startsWith("@/"))
      return { default: () => {}, generateSlug: () => "" };
    if (name.startsWith("."))
      return load(path.resolve(path.dirname(file), name + ".ts"));
    return req(name);
  });
  return result;
}
const { POST } = load("app/api/status-processing/procurement/route.ts");
async function clean() {
  await db.messages.deleteMany({ where: { pidOrder: id } });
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
  await db.orders.deleteMany({ where: { pidOrder: id } });
}
function request() {
  const body = new FormData();
  for (const [k, v] of Object.entries({
    pidUser: "LOCAL_BUYER_CUSTOMER",
    pidOrder: id,
    currentStatus: "pending",
    newStatus: "approved",
    pidMessage: "QA_MESSAGE_" + Date.now(),
    message: "Local approval integration test",
  }))
    body.set(k, v);
  return new Request(
    "http://localhost:3025/api/status-processing/procurement",
    { method: "POST", headers: { origin: "http://localhost:3025" }, body },
  );
}
(async () => {
  await clean();
  await db.orders.create({
    data: { pidOrder: id, pidUser: "LOCAL_BUYER_CUSTOMER", status: "pending" },
  });
  allow = false;
  assert.equal((await POST(request())).status, 403);
  assert.equal(
    (
      await db.orders.findUnique({
        where: { pidOrder: id },
        select: { status: true },
      })
    ).status,
    "pending",
  );
  allow = true;
  const result = await POST(request());
  assert.equal(result.status, 200);
  assert.equal((await result.json()).statusx, "SUCCESS");
  const order = await db.orders.findUnique({
    where: { pidOrder: id },
    select: { status: true, pidAdmin: true },
  });
  assert.equal(order.status, "approved");
  assert.equal(order.pidAdmin, "LOCAL_REVIEWER_PREVIEW");
  const [number] =
    await db.$queryRaw`SELECT orderNumber FROM procurement_purchasing WHERE pidOrder=${id}`;
  assert(number.orderNumber >= 2001);
  assert.equal(
    (
      await db.$queryRaw`SELECT COUNT(*) n FROM procurement_buyer_emails WHERE pidOrder=${id}`
    )[0].n,
    2n,
  );
  assert.equal(callbacks.length, 1);
  assert.equal(mail.length, 1);
  const retry = await POST(request());
  assert.equal(retry.status, 409);
  assert.equal(
    (
      await db.$queryRaw`SELECT COUNT(*) n FROM procurement_buyer_emails WHERE pidOrder=${id}`
    )[0].n,
    2n,
  );
  console.log(
    "PASS APPROVAL: real status handler atomically approves, assigns reviewer, numbers and queues all Buyers; existing customer email remains; stale repeat rejected. Email/WhatsApp transports are stubbed.",
  );
  await clean();
})()
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    await clean();
  })
  .finally(() => db.$disconnect());
