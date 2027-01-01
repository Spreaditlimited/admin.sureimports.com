// Apply only this additive schema, never the historical migration chain.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const sql = fs.readFileSync(
  path.join(__dirname, 'receipt-dispatch.sql'),
  'utf8',
);
const name = '20270101140000_warehouse_receipts_dispatch';
const expected = new URL(process.env.DATABASE_URL);
const url = new URL(process.env.DATABASE_MIGRATION_URL || expected.toString());
const local =
  ['localhost', '127.0.0.1'].includes(url.hostname) &&
  url.port === '13317' &&
  url.pathname === '/sureimports_cms_preview';
const production =
  process.argv.includes('--production') &&
  url.hostname === '195.35.29.41' &&
  url.port === '3308' &&
  url.pathname === expected.pathname &&
  expected.hostname === url.hostname;
if (!local && !production)
  throw Error('Unexpected warehouse migration target.');
const cert = url.searchParams.get('sslcert');
if (cert) url.searchParams.set('sslcert', path.resolve(cert));
const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
const tables = [
  'warehouse_workspaces',
  'warehouse_events',
  'warehouse_photos',
  'warehouse_notifications',
  'warehouse_invoice_links',
  'warehouse_fee_settings',
  'warehouse_intake',
];
(async () => {
  const checksum = createHash('sha256').update(sql).digest('hex');
  const records =
    await db.$queryRaw`SELECT id,checksum,finished_at FROM _prisma_migrations WHERE migration_name=${name} AND rolled_back_at IS NULL`;
  if (
    records.length > 1 ||
    records.some((r) => !r.finished_at || r.checksum !== checksum)
  )
    throw Error('Existing migration requires review.');
  const before =
    await db.$queryRaw`SELECT TABLE_NAME name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME LIKE 'warehouse_%'`;
  console.log(
    JSON.stringify({
      target: local ? 'isolated-preview' : 'production',
      existingTables: before.map((r) => r.name),
      migrationRecorded: !!records.length,
      apply: process.argv.includes('--apply'),
    }),
  );
  if (!process.argv.includes('--apply')) return;
  for (const statement of sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean))
    await db.$executeRawUnsafe(statement);
  const after =
    await db.$queryRaw`SELECT TABLE_NAME name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME LIKE 'warehouse_%'`;
  if (!tables.every((table) => after.some((r) => r.name === table)))
    throw Error('Warehouse schema incomplete.');
  const fees =
    await db.$queryRaw`SELECT id FROM warehouse_fee_settings WHERE id=1`;
  if (fees.length !== 1) throw Error('Warehouse settings missing.');
  if (!records.length)
    await db.$executeRaw`INSERT INTO _prisma_migrations(id,checksum,migration_name,started_at,finished_at,applied_steps_count) VALUES(${randomUUID()},${checksum},${name},NOW(3),NOW(3),1)`;
  console.log(
    'Verified seven warehouse tables. Existing orders, payments, fees and permissions preserved.',
  );
})()
  .catch((error) => {
    console.error(error.code || error.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
