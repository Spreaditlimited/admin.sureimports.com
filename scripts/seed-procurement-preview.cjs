process.chdir(require("node:path").resolve(__dirname, ".."));
const { createRequire } = require("node:module"),
  requireAdmin = createRequire(process.cwd() + "/package.json");
requireAdmin("@next/env").loadEnvConfig(process.cwd(), true);
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = requireAdmin("typescript"),
  { PrismaClient } = requireAdmin("@prisma/client"),
  bcrypt = requireAdmin("bcryptjs"),
  jwt = requireAdmin("jsonwebtoken");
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
      : requireAdmin(id),
  );
  return result;
}
const { registerApprovedOrder, purchasingStore } = load(
  "lib/procurement/purchasing-store.ts",
);
const reviewer = "LOCAL_REVIEWER_PREVIEW",
  buyer = "LOCAL_BUYER_PREVIEW",
  other = "LOCAL_BUYER_SECOND",
  customer = "LOCAL_BUYER_CUSTOMER",
  password = "Preview-Only-2026!";
(async () => {
  for (const [id, first, last, email, key] of [
    [
      reviewer,
      "Reviewer",
      "Preview",
      "reviewer-preview@example.invalid",
      "procurement",
    ],
    [
      buyer,
      "Buyer",
      "Preview",
      "buyer-preview@example.invalid",
      "procurement_buying",
    ],
    [
      other,
      "Second",
      "Buyer",
      "second-buyer@example.invalid",
      "procurement_buying",
    ],
  ]) {
    const hash = await bcrypt.hash(password, 10);
    await db.admin.upsert({
      where: { pidUser: id },
      create: {
        pidUser: id,
        userFirstname: first,
        userLastname: last,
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
  await db.users.upsert({
    where: { pidUser: customer },
    create: {
      pidUser: customer,
      userEmail: "private-customer@example.invalid",
      userFirstname: "Private",
      userLastname: "Customer",
      userPhone: "+2348000000022",
    },
    update: {},
  });
  for (let i = 0; i < 8; i++) {
    const id = "LOCAL_BUYER_ORDER_" + i;
    await db.orders.upsert({
      where: { pidOrder: id },
      create: {
        pidOrder: id,
        pidUser: customer,
        orderName: "Local preview products " + (i + 1),
        status: i < 6 ? "approved" : i === 6 ? "pending" : "saved",
        currencyType: "CNY",
        destinationCountry: "Nigeria",
        shippingPlan: "air",
        pidAdmin: reviewer,
        shippingAddress: "PRIVATE CUSTOMER ADDRESS DO NOT EXPOSE",
        createdAt: new Date(Date.now() - (8 - i) * 3600000),
        updatedAt: new Date(),
      },
      update: {},
    });
    await db.products.upsert({
      where: { pidProduct: id + "_PRODUCT" },
      create: {
        pidProduct: id + "_PRODUCT",
        pidUser: customer,
        pidOrder: id,
        productName:
          i % 2 ? "USB-C charging cables" : "Insulated drink bottles",
        productLink: "https://detail.1688.com/offer/123456789.html",
        productQuantity: i % 2 ? 100 : 50,
        productPrice: i % 2 ? 8.5 : 12.5,
        productInfo:
          "Black and white. Please check samples. private-customer@example.invalid +2348000000022",
      },
      update: {},
    });
    if (i < 6)
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${id} FOR UPDATE`;
        await registerApprovedOrder(tx, id, reviewer, false);
      });
  }
  for (const i of [0, 1]) {
    const id = "LOCAL_BUYER_ORDER_" + i;
    const [p] =
      await db.$queryRaw`SELECT * FROM procurement_purchasing WHERE pidOrder=${id}`;
    if (p.state === "OPEN")
      await purchasingStore(db).act({
        pidOrder: id,
        actorId: buyer,
        reviewer: false,
        action: "claim",
        revision: p.revision,
      });
  }
  console.log(
    "Created LOCAL-only Reviewer/Buyer preview accounts and six approved sample orders; no emails sent.",
  );
})()
  .catch((e) => {
    console.error(e.code || e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
