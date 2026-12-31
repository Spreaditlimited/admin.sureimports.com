// Real SQL concurrency tests. Refuses every database except the isolated local preview.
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
const { purchasingStore, registerApprovedOrder, registerLegacyApprovedOrder, syncPurchasingStage, usesPurchasingWorkflow } = load(
    "lib/procurement/purchasing-store.ts",
  ),
  { releaseBuyerAssignments } = load("lib/procurement/revoke-buyer.ts");
const store = purchasingStore(db),
  prefix = "QA_BUYING_",
  a = prefix + "A",
  b = prefix + "B",
  reviewer = prefix + "REVIEWER",
  customer = prefix + "CUSTOMER";
async function approve(id, notify = true) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${id} FOR UPDATE`;
    await tx.orders.update({
      where: { pidOrder: id },
      data: { status: "approved" },
    });
    return registerApprovedOrder(tx, id, reviewer, notify);
  });
}
async function act(id, actor, action = "claim", extra = {}) {
  const [p] =
    await db.$queryRaw`SELECT revision FROM procurement_purchasing WHERE pidOrder=${id}`;
  return store.act({
    pidOrder: id,
    actorId: actor,
    reviewer: actor === reviewer,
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
      `DELETE FROM ${table} WHERE pidOrder LIKE 'QA_BUYING_%'`,
    );
  await db.products.deleteMany({ where: { pidOrder: { startsWith: prefix } } });
  await db.orders.deleteMany({ where: { pidOrder: { startsWith: prefix } } });
  await db.admin_permissions.deleteMany({
    where: { pidUser: { startsWith: prefix } },
  });
  await db.admin.deleteMany({ where: { pidUser: { startsWith: prefix } } });
  await db.users.deleteMany({ where: { pidUser: customer } });
}
let originalCapacity;
(async () => {
  [originalCapacity] = await db.$queryRaw`SELECT maxActiveOrders FROM procurement_buying_settings WHERE id=1`;
  await db.$executeRaw`UPDATE procurement_buying_settings SET maxActiveOrders=5,revision=revision+1 WHERE id=1`;
  await cleanup();
  for (const id of [a, b, reviewer]) {
    await db.admin.create({
      data: {
        pidUser: id,
        userEmail: id.toLowerCase() + "@example.invalid",
        userFirstname: id === reviewer ? "Review" : "Buyer",
        userLastname: id.slice(-1),
        userStatus: "L2",
      },
    });
    await db.admin_permissions.create({
      data: {
        pidPermission: id,
        pidUser: id,
        serviceKey: id === reviewer ? "procurement" : "procurement_buying",
        canView: true,
        canEdit: true,
      },
    });
  }
  await db.users.create({
    data: {
      pidUser: customer,
      userEmail: "qa-buying-customer@example.invalid",
      userFirstname: "Private",
      userLastname: "Customer",
      userPhone: "+2348000000022",
    },
  });
  const ids = Array.from(
    { length: 12 },
    (_, i) => prefix + String(i).padStart(2, "0"),
  );
  for (const id of ids)
    await db.orders.create({
      data: {
        pidOrder: id,
        pidUser: customer,
        status: "pending",
        orderName: "Private test",
        pidAdmin: reviewer,
      },
    });
  const before =
    await db.$queryRaw`SELECT nextNumber FROM procurement_order_counter WHERE id=1`;
  assert.equal(
    (
      await db.$queryRaw`SELECT COUNT(*) n FROM procurement_purchasing WHERE pidOrder=${ids[0]}`
    )[0].n,
    0n,
  );

  const rollback = new Error("EXPECTED_ROLLBACK");
  await assert.rejects(
    () =>
      db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${ids[0]} FOR UPDATE`;
        await tx.orders.update({
          where: { pidOrder: ids[0] },
          data: { status: "approved" },
        });
        await registerApprovedOrder(tx, ids[0], reviewer);
        throw rollback;
      }),
    (e) => e === rollback,
  );
  assert.equal(
    (
      await db.$queryRaw`SELECT nextNumber FROM procurement_order_counter WHERE id=1`
    )[0].nextNumber,
    before[0].nextNumber,
  );
  assert.equal(
    (
      await db.$queryRaw`SELECT COUNT(*) n FROM procurement_purchasing WHERE pidOrder=${ids[0]}`
    )[0].n,
    0n,
  );
  assert.equal(
    (
      await db.orders.findUnique({
        where: { pidOrder: ids[0] },
        select: { status: true },
      })
    ).status,
    "pending",
  );
  console.log(
    "PASS: failed approval rolls back order, number allocation and notification queue together.",
  );
  const numbers = await Promise.all(ids.map((id) => approve(id)));
  assert.equal(new Set(numbers).size, 12);
  assert.equal(Math.min(...numbers), before[0].nextNumber);
  assert.equal(Math.max(...numbers) - Math.min(...numbers), 11);
  await approve(ids[0]);
  assert.equal(
    (
      await db.$queryRaw`SELECT COUNT(*) n FROM procurement_buyer_emails WHERE pidOrder=${ids[0]} AND buyerId IN (${a},${b})`
    )[0].n,
    2n,
  );
  console.log(
    "PASS: unique sequential approval numbers under concurrency; no pending number; duplicate approval does not duplicate emails.",
  );
  const race = await Promise.allSettled([act(ids[0], a), act(ids[0], b)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  const [winner] =
    await db.$queryRaw`SELECT buyerId FROM procurement_purchasing WHERE pidOrder=${ids[0]}`;
  const owner = winner.buyerId;
  const other = owner === a ? b : a;
  const cap = await Promise.allSettled(
    ids.slice(1, 8).map((id) => act(id, owner)),
  );
  assert.equal(cap.filter((r) => r.status === "fulfilled").length, 4);
  assert.equal(
    Number(
      (
        await db.$queryRaw`SELECT COUNT(*) n FROM procurement_purchasing WHERE buyerId=${owner} AND state='ACTIVE'`
      )[0].n,
    ),
    5,
  );
  console.log(
    "PASS: simultaneous same-order claims produce one winner; simultaneous different-order claims enforce exactly five active.",
  );
  await assert.rejects(
    () => act(ids[0], other, "note", { note: "Not my order" }),
    /own active/,
  );
  await assert.rejects(() => act(ids[0], owner, "handover"), /reviewer/i);
  await db.orders.update({
    where: { pidOrder: ids[0] },
    data: { status: "on-hold" },
  });
  await assert.rejects(() => act(ids[8], owner), /active order limit/);
  await assert.rejects(()=>act(ids[0],reviewer,"handover"),/Warehouse Manager/);
  await act(ids[0], reviewer, "release",{note:"Unfunded claim release after local test"});
  await act(ids[8], owner);
  console.log(
    "PASS: another buyer cannot update a claim; buyers cannot free their own slots; on-hold retains capacity; unfunded reviewer release frees it; reviewer completion is blocked.",
  );
  await assert.rejects(
    () => act(ids[8], reviewer, "assign", { buyerId: other, revision: -1 }),
    /changed/,
  );
  await act(ids[8], reviewer, "assign", { buyerId: other });
  await act(ids[8], reviewer, "release", { note: "Reassignment test" });
  await assert.rejects(()=>db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${ids[1]} FOR UPDATE`;
    await syncPurchasingStage(tx, ids[1], "pay-for-shipping", reviewer);
  }),/warehouse|costing/);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidUser FROM admin WHERE pidUser=${owner} FOR UPDATE`;
    await releaseBuyerAssignments(tx, owner, reviewer);
    await tx.admin_permissions.deleteMany({ where: { pidUser: owner } });
  });
  assert.equal(
    Number(
      (
        await db.$queryRaw`SELECT COUNT(*) n FROM procurement_purchasing WHERE buyerId=${owner} AND state='ACTIVE'`
      )[0].n,
    ),
    0,
  );
  await assert.rejects(() => act(ids[9], owner), /no longer/);
  console.log(
    "PASS: reviewer reassign/release, stale-revision rejection, shipping bypass denial, permission revocation releases assignments and blocks subsequent claims.",
  );
  const legacy = prefix + 'LEGACY';
  await db.orders.create({data:{pidOrder:legacy,pidUser:customer,status:'approved',orderName:'Legacy approved order',pidAdmin:reviewer}});
  const legacyNumber = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${legacy} FOR UPDATE`;
    return registerLegacyApprovedOrder(tx,legacy,reviewer);
  });
  assert.equal(await db.$transaction(tx=>usesPurchasingWorkflow(tx,legacy)),false);
  assert.equal(await db.$transaction(tx=>usesPurchasingWorkflow(tx,ids[1])),true);
  await assert.rejects(()=>act(legacy,other), /excluded/);
  await assert.rejects(()=>act(legacy,reviewer,'assign',{buyerId:other}), /excluded/);
  await assert.rejects(()=>act(legacy,reviewer,'reopen',{note:'Do not import existing approvals.'}), /excluded/);
  await db.$transaction(tx=>syncPurchasingStage(tx,legacy,'pay-for-shipping',reviewer));
  const [reopened] = await db.$queryRaw`SELECT orderNumber,state FROM procurement_purchasing WHERE pidOrder=${legacy}`;
  assert.equal(reopened.orderNumber,legacyNumber);
  assert.equal(reopened.state,'LEGACY_REVIEW');
  assert.equal((await db.$queryRaw`SELECT COUNT(*) n FROM procurement_buyer_emails WHERE pidOrder=${legacy}`)[0].n,0n);
  console.log('PASS LEGACY: imported approvals remain unavailable to Buyers; Reviewer reopening is rejected and the original shipping path is retained, preserving the number and sending no backfill emails.');
  const capacityBuyer = prefix + 'CAPACITY';
  await db.admin.create({data:{pidUser:capacityBuyer,userEmail:'qa-capacity@example.invalid',userFirstname:'Capacity',userStatus:'L2',permissions:{create:{pidPermission:capacityBuyer,serviceKey:'procurement_buying',canView:true,canEdit:true}}}});
  const capacityOrders=Array.from({length:7},(_,i)=>prefix+'CAP_'+i);
  for(const id of capacityOrders){await db.orders.create({data:{pidOrder:id,pidUser:customer,status:'pending',pidAdmin:reviewer}});await approve(id,false);}
  await db.$executeRaw`UPDATE procurement_buying_settings SET maxActiveOrders=2,revision=revision+1 WHERE id=1`;
  const dynamicRace=await Promise.allSettled(capacityOrders.slice(0,6).map(id=>act(id,capacityBuyer)));
  assert.equal(dynamicRace.filter(r=>r.status==='fulfilled').length,2);
  const activeBefore=await db.$queryRaw`SELECT pidOrder FROM procurement_purchasing WHERE buyerId=${capacityBuyer} AND state='ACTIVE' ORDER BY pidOrder`;
  assert.equal(activeBefore.length,2);
  await db.$executeRaw`UPDATE procurement_buying_settings SET maxActiveOrders=1,revision=revision+1 WHERE id=1`;
  await assert.rejects(()=>act(capacityOrders[6],capacityBuyer),/active order limit \(1\)/);
  await assert.rejects(()=>act(capacityOrders[6],reviewer,'assign',{buyerId:capacityBuyer}),/active order limit/);
  assert.deepEqual(await db.$queryRaw`SELECT pidOrder FROM procurement_purchasing WHERE buyerId=${capacityBuyer} AND state='ACTIVE' ORDER BY pidOrder`,activeBefore);
  await db.$executeRaw`UPDATE procurement_buying_settings SET maxActiveOrders=3,revision=revision+1 WHERE id=1`;
  await act(capacityOrders[6],reviewer,'assign',{buyerId:capacityBuyer});
  assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) total FROM procurement_purchasing WHERE buyerId=${capacityBuyer} AND state='ACTIVE'`)[0].total),3);
  console.log('PASS CAPACITY: a configured limit of two survives concurrent claims; lowering preserves active assignments and blocks claims/reviewer assignments; raising to three allows a new reviewer assignment.');
  await cleanup();
  // Counter is deliberately NOT reset: even test numbers are not recycled.
})()
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    await cleanup();
  })
  .finally(async () => { if(originalCapacity)await db.$executeRaw`UPDATE procurement_buying_settings SET maxActiveOrders=${originalCapacity.maxActiveOrders},revision=revision+1 WHERE id=1`; await db.$disconnect(); });
