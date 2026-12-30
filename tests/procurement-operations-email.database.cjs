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
  messages = [];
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
    if (name === "@/lib/prisma") return { prisma: db };
    if (name === "@/lib/email/config/nodemailerConfig")
      return {
        default: {
          sendMail: async (m) => {
            messages.push(m);
            return { accepted: [m.to] };
          },
        },
      };
    if (name.startsWith("@/")) return load(name.replace("@/", "") + ".ts");
    if (name.startsWith("."))
      return load(path.resolve(path.dirname(file), name + ".ts"));
    return req(name);
  });
  return result;
}
const { queueFundingReminders, dispatchOperationsEmails } = load(
  "lib/procurement/operations-email.ts",
);
const buyer = "QA_OPS_MAIL_BUYER",
  ids = ["QA_OPS_MAIL_DRAFT", "QA_OPS_MAIL_SUBMITTED", "QA_OPS_MAIL_APPROVED"];
async function clean() {
  for (const table of [
    "procurement_operations_emails",
    "procurement_operations",
    "procurement_purchasing",
  ])
    await db.$executeRawUnsafe(
      `DELETE FROM ${table} WHERE pidOrder LIKE 'QA_OPS_MAIL_%'`,
    );
  await db.admin_permissions.deleteMany({ where: { pidUser: buyer } });
  await db.admin.deleteMany({ where: { pidUser: buyer } });
}
(async () => {
  await clean();
  await db.admin.create({
    data: {
      pidUser: buyer,
      userEmail: "qa-ops-reminder@example.invalid",
      userFirstname: "Local",
      userLastname: "Reminder test",
      userStatus: "L2",
    },
  });
  await db.admin_permissions.create({
    data: {
      pidPermission: buyer,
      pidUser: buyer,
      serviceKey: "procurement_buying",
      canView: true,
      canEdit: true,
    },
  });
  const now = new Date(),
    claimed = new Date(now.getTime() - 49 * 3600000);
  for (let i = 0; i < ids.length; i++) {
    const number = 990001 + i;
    await db.$executeRaw`INSERT INTO procurement_purchasing (pidOrder,orderNumber,buyerId,state,claimedAt) VALUES (${ids[i]},${number},${buyer},'ACTIVE',${claimed})`;
    await db.$executeRaw`INSERT INTO procurement_operations (pidOrder,budgetState,fundingState,data) VALUES (${ids[i]},${["DRAFT", "SUBMITTED", "APPROVED"][i]},${i === 2 ? "AWAITING_FUNDS" : "AWAITING_BUDGET"},${JSON.stringify({ version: 1 })})`;
  }
  await queueFundingReminders(now);
  const first =
    await db.$queryRaw`SELECT pidOrder,kind,recipientId FROM procurement_operations_emails WHERE pidOrder LIKE 'QA_OPS_MAIL_%'`;
  assert(
    first.some(
      (r) =>
        r.kind === "FUNDING_24" &&
        r.pidOrder === ids[0] &&
        r.recipientId === buyer,
    ),
  );
  assert(first.some((r) => r.kind === "FUNDING_48"));
  const reviewer = await db.admin_permissions.findFirst({
      where: { serviceKey: "procurement", canView: true },
      select: { pidUser: true },
    }),
    funder = await db.admin_permissions.findFirst({
      where: { serviceKey: "procurement_funding", canView: true },
      select: { pidUser: true },
    });
  assert(
    first.some(
      (r) =>
        r.kind === "FUNDING_24" &&
        r.pidOrder === ids[1] &&
        r.recipientId === reviewer.pidUser,
    ),
  );
  assert(
    first.some(
      (r) =>
        r.kind === "FUNDING_24" &&
        r.pidOrder === ids[2] &&
        r.recipientId === funder.pidUser,
    ),
  );
  await queueFundingReminders(now);
  assert.equal(
    (
      await db.$queryRaw`SELECT COUNT(*) n FROM procurement_operations_emails WHERE pidOrder LIKE 'QA_OPS_MAIL_%'`
    )[0].n,
    BigInt(first.length),
  );
  process.env.PROCUREMENT_BUYER_EMAILS_ENABLED = "true";
  await Promise.all([
    dispatchOperationsEmails(ids[0]),
    dispatchOperationsEmails(ids[0]),
  ]);
  const keys = messages.map((m) => m.messageId);
  assert.equal(new Set(keys).size, keys.length);
  assert(messages.length > 0);
  assert(
    messages.every(
      (m) =>
        m.html.includes("Operational notification") &&
        !m.html.includes("private-customer"),
    ),
  );
  await db.$executeRaw`UPDATE procurement_operations SET fundingState='FUNDED' WHERE pidOrder=${ids[2]}`;
  const before = messages.length;
  await dispatchOperationsEmails(ids[2]);
  assert.equal(messages.length, before);
  const resolved =
    await db.$queryRaw`SELECT status FROM procurement_operations_emails WHERE pidOrder=${ids[2]}`;
  assert(resolved.every((r) => r.status === "CANCELLED"));
  console.log(
    "PASS REMINDERS: 24-hour notices route to Buyer/Reviewer/Funding by stage; 48-hour escalation is deduplicated; concurrent dispatch sends once; resolved funding cancels stale alerts. SMTP is stubbed.",
  );
  await clean();
})()
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    await clean();
  })
  .finally(() => db.$disconnect());
