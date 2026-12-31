const path = require('path'),
  crypto = require('crypto'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'),
  main = path.resolve(root, '../sureimports.com');
const previousDirectory=process.cwd();process.chdir(main);
const { url } = require(main + '/scripts/group-buy/local-db.cjs');
process.chdir(previousDirectory);
require(root + '/node_modules/@next/env').loadEnvConfig(root, true);
process.env.DATABASE_URL = url;
const { PrismaClient } = require(root + '/node_modules/@prisma/client'),
  db = new PrismaClient({ datasources: { db: { url } } }),
  jwt = require(root + '/node_modules/jsonwebtoken'),
  bcrypt = require(root + '/node_modules/bcryptjs');
if (!process.env.JWT_SECRET)
  throw Error('Local session signing configuration missing');
const base = 'http://localhost:3035',
  suffix = crypto.randomUUID().slice(0, 8),
  id = 'FINANCE_ACCESS_' + suffix;
const token = (pidUser) =>
  jwt.sign({ pidUser }, process.env.JWT_SECRET, { expiresIn: '10m' });
const get = (pidUser) =>
  fetch(base + '/api/business-finance?view=rates', {
    headers: pidUser ? { cookie: 'token=' + token(pidUser) } : {},
  });
const post = (pidUser, body, origin = base) =>
  fetch(base + '/api/business-finance', {
    method: 'POST',
    headers: {
      cookie: 'token=' + token(pidUser),
      'content-type': 'application/json',
      ...(origin ? { origin } : {}),
    },
    body: JSON.stringify(body),
  });
(async () => {
  await db.admin.create({
    data: {
      pidUser: id,
      userEmail: 'finance-access-' + suffix + '@example.invalid',
      userFirstname: 'Finance',
      userLastname: 'QA',
      userStatus: 'L2',
      userCid: 'VERIFIED',
    },
  });
  try {
    assert.equal((await get()).status, 401);
    assert.equal((await get(id)).status, 403);
    const owner = await db.admin.findFirst({
      where: { userEmail: 'training-admin@example.invalid' },
    });
    assert(owner);
    const assign = async (keys) =>
      fetch(base + '/api/crud/admin/permissions', {
        method: 'POST',
        headers: {
          cookie: 'token=' + token(owner.pidUser),
          origin: base,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ pidUser: id, serviceKeys: keys }),
      });
    const assigned = await assign(['business_finance']);
    assert.equal(assigned.status, 200, await assigned.text());
    const saved = await db.admin_permissions.findUnique({
      where: {
        pidUser_serviceKey: { pidUser: id, serviceKey: 'business_finance' },
      },
    });
    assert(saved?.canView && saved?.canEdit);
    await db.admin_permissions.update({
      where: {
        pidUser_serviceKey: { pidUser: id, serviceKey: 'business_finance' },
      },
      data: { canEdit: false },
    });
    const allowed = await get(id);
    assert.equal(allowed.status, 200, await allowed.text());
    assert.equal(
      (
        await post(id, {
          action: 'rate',
          requestKey: crypto.randomUUID(),
          data: {},
        })
      ).status,
      403,
    );
    await db.admin_permissions.update({
      where: {
        pidUser_serviceKey: { pidUser: id, serviceKey: 'business_finance' },
      },
      data: { canEdit: true },
    });
    assert.equal(
      (
        await post(
          id,
          { action: 'rate', requestKey: crypto.randomUUID(), data: {} },
          'https://unrelated.invalid',
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await post(
          id,
          { action: 'rate', requestKey: crypto.randomUUID(), data: {} },
          null,
        )
      ).status,
      403,
    );
    const reference = crypto.randomUUID();
    const body = {
      action: 'rate',
      requestKey: reference,
      data: {
        type: 'RMB',
        currency: 'NGN',
        provider: 'QA HTTP finance rate ' + suffix,
        rate: '227',
        effectiveAt: new Date().toISOString(),
        notes: 'Disposable local access test',
      },
    };
    const created = await post(id, body);
    assert.equal(created.status, 200, await created.text());
    const repeated = await post(id, body);
    assert.equal(repeated.status, 200);
    assert.equal((await repeated.json()).replayed, true);
    const revoked = await assign([]);
    assert.equal(revoked.status, 200);
    assert.equal((await get(id)).status, 403);
    assert.equal((await post(id, body)).status, 403);
    assert.equal((await get(owner.pidUser)).status, 200);
    const exportResult = await fetch(
      base + '/api/business-finance?period=all&format=csv',
      { headers: { cookie: 'token=' + token(owner.pidUser) } },
    );
    assert.equal(exportResult.status, 200);
    assert(exportResult.headers.get('content-type').includes('text/csv'));
    console.log(
      'PASS: anonymous denial, assignment, view-only protection, edit access, strict origin, idempotent save, revocation, super-admin override and protected CSV export. No production calls.',
    );
  } finally {
    await db.$executeRaw`DELETE FROM finance_events WHERE actorId=${id}`;
    await db.$executeRaw`DELETE FROM finance_records WHERE recordedBy=${id}`;
    await db.admin_permissions.deleteMany({ where: { pidUser: id } });
    await db.admin.delete({ where: { pidUser: id } });
  }
  const exists = await db.admin.findUnique({
    where: { userEmail: 'finance-review@example.invalid' },
  });
  if (!exists)
    await db.admin.create({
      data: {
        pidUser: 'FINANCE_REVIEW_ADMIN',
        userEmail: 'finance-review@example.invalid',
        userFirstname: 'Finance',
        userLastname: 'Review',
        userStatus: 'L1',
        userCid: 'VERIFIED',
        userPassword: await bcrypt.hash('Local-finance-review-2027!', 8),
      },
    });
  console.log('Synthetic local review account is ready.');
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
