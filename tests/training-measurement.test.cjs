const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  ts = require("typescript");
const { Prisma } = require("@prisma/client");
function load(file, modules = {}) {
  const m = { exports: {} };
  new Function(
    "require",
    "module",
    "exports",
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
  )((id) => (id in modules ? modules[id] : require(id)), m, m.exports);
  return m.exports;
}
const policy = load("lib/trainingMeasurement.ts");
const datePolicy = load("lib/trainingDateFilter.ts", {
  "@/lib/financials/payment-policy": load("lib/financials/payment-policy.ts"),
});
const record = (extra = {}) => ({
  registrationId: "fixture",
  consent: "ACCEPTED",
  source: {},
  status: "SENT",
  reason: null,
  attempts: 1,
  eventsReceived: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
});
test("unknown historical sources and consent choices are not presented as organic conversions", () => {
  assert.equal(policy.sourceSummary(null, null).group, "Source not recorded");
  assert.equal(
    policy.sourceSummary("DECLINED", {
      utm_source: "fb",
      utm_medium: "paid_social",
    }).group,
    "Optional tracking off",
  );
  assert.equal(
    policy.sourceSummary("UNSET", null).group,
    "Optional tracking off",
  );
  assert.equal(
    policy.sourceSummary("ACCEPTED", {}).group,
    "Direct or unlabelled",
  );
});
test("paid ads, WhatsApp returns, organic posts and unlabelled social referrals remain distinct", () => {
  for (const [raw, expected] of [
    [{ utm_source: "fb", utm_medium: "paid_social" }, "Paid social"],
    [{ utm_source: "whatsapp", utm_medium: "conversation" }, "WhatsApp"],
    [
      { utm_source: "facebook", utm_medium: "organic_social" },
      "Organic social",
    ],
    [{ referrer: "facebook" }, "Social · unlabelled"],
    [{ utm_source: "google", utm_medium: "cpc" }, "Paid search"],
    [{ referrer: "google" }, "Search referral"],
  ])
    assert.equal(policy.sourceSummary("ACCEPTED", raw).group, expected);
});
test("source display ignores private URLs and invalid values", () => {
  assert.deepEqual(policy.trainingSource("{broken"), {});
  assert.deepEqual(
    policy.trainingSource({
      utm_source: "whatsapp",
      pageUrl: "https://private/?email=person",
      utm_content: "person@example.com",
    }),
    { utm_source: "whatsapp" },
  );
});
test("receipts are described as received events rather than attributed conversions", () => {
  assert.match(policy.measurementStatus(record()).detail, /does not confirm/);
  assert.equal(policy.measurementStatus().label, "Not recorded");
  assert.equal(
    policy.measurementStatus(record({ status: "FAILED" })).label,
    "Delivery failed",
  );
  assert.equal(
    policy.measurementStatus(
      record({ status: "SKIPPED", reason: "CONSENT_UNSET" }),
    ).label,
    "Not sent",
  );
  assert.match(policy.skipReason("CONSENT_DECLINED"), /declined/);
  assert.match(policy.skipReason("NON_PRODUCTION"), /local preview/);
  assert.equal(policy.consentLabel("UNSET"), "No choice recorded");
});
test("interrupted deliveries are flagged; fresh in-flight events remain pending", () => {
  assert.equal(
    policy.measurementStatus(
      record({
        status: "SENDING",
        updatedAt: new Date(Date.now() - 11 * 60000),
      }),
    ).label,
    "Check delivery",
  );
  assert.equal(
    policy.measurementStatus(record({ status: "SENDING" })).label,
    "Sending",
  );
});
test("snapshot counts all grouped registrations and preserves unknown coverage", () => {
  const make = (data) => ({
    consent: null,
    sourceLabel: null,
    mediumLabel: null,
    referrerLabel: null,
    campaignLabel: null,
    total: 0n,
    received: 0n,
    failed: 0n,
    pending: 0n,
    skipped: 0n,
    unrecorded: 0n,
    ...data,
  });
  const result = policy.snapshot([
    make({ total: 10n, unrecorded: 10n }),
    make({
      consent: "ACCEPTED",
      sourceLabel: "fb",
      mediumLabel: "paid_social",
      total: 5n,
      received: 4n,
      failed: 1n,
    }),
    make({
      consent: "ACCEPTED",
      sourceLabel: "whatsapp",
      total: 3n,
      received: 3n,
    }),
  ]);
  assert.equal(result.totals.registered, 18);
  assert.equal(result.totals.received, 7);
  assert.equal(result.totals.unrecorded, 10);
  assert.equal(
    result.sources.reduce((n, g) => n + g.total, 0),
    18,
  );
});
function page(access, queries, size = 1, unavailable = false) {
  const prisma = {
    $queryRaw: async (query) => {
      const sql = query.sql || query.join("?");
      queries.push(sql);
      if (sql.includes("SELECT enabled,")) return [{ enabled: 1 }];
      if (sql.includes("SELECT r.id,"))
        return Array.from({ length: size }, (_, i) => ({ id: "fixture-" + i }));
      if (sql.includes("SELECT COUNT(*) AS total FROM training_registrations"))
        return [{ total: 150n }];
      if (sql.includes("training_measurement")) {
        if (unavailable)
          throw Object.assign(Error("fixture"), { code: "P2010" });
        return [];
      }
      return [];
    },
  };
  return load("app/(dashboard)/dashboard/training/page.tsx", {
    "lucide-react": {
      Users: () => null,
      Mail: () => null,
      Video: () => null,
      CalendarClock: () => null,
    },
    "./TrainingDateFilter": () => null,
    "@/lib/trainingDateFilter": datePolicy,
    "./TrainingSnapshot": () => null,
    "./TrainingRegistrations": () => null,
    "./InvitationAdmin": () => null,
    "./TrainingForm": () => null,
    "@/lib/prisma": { prisma },
    "@/lib/trainingAccess": { trainingAccess: async () => ({ ok: access }) },
    "@/lib/ui/admin-buttons": { adminButtons: {} },
    "@/components/search/AdminSearchInput": {
      AdminSearchInput: () => null,
      AdminSearchButton: () => null,
    },
    "next/navigation": {
      redirect: () => {
        throw Error("DENIED");
      },
    },
  }).default;
}
test("revoked training access is rejected before any database read", async () => {
  const queries = [];
  await assert.rejects(
    page(false, queries)({ searchParams: Promise.resolve({}) }),
    /DENIED/,
  );
  assert.equal(queries.length, 0);
});
test("measurement reads remain two batched queries for one or one hundred visible registrations", async () => {
  for (const size of [1, 100]) {
    const queries = [];
    await page(
      true,
      queries,
      size,
    )({ searchParams: Promise.resolve({ q: "fixture" }) });
    assert.equal(
      queries.filter((q) => q.includes("training_measurement")).length,
      2,
    );
    assert.equal(
      queries.filter((q) =>
        q.includes("SELECT COUNT(*) AS total FROM training_registrations"),
      ).length,
      1,
    );
    assert(
      queries
        .find((q) =>
          q.includes("SELECT COUNT(*) AS total FROM training_registrations"),
        )
        .includes("LIKE"),
    );
  }
});
test("an unavailable measurement table does not take registration or email controls offline", async () => {
  const queries = [];
  const result = await page(
    true,
    queries,
    1,
    true,
  )({ searchParams: Promise.resolve({}) });
  assert(result);
  assert(queries.some((q) => q.includes("training_outbox")));
});

test("default-enabled measurement is labelled honestly and contributes its recorded campaign source", () => {
  assert.equal(policy.consentLabel("DEFAULT"), "Enabled by default");
  assert.equal(
    policy.sourceSummary("DEFAULT", {
      utm_source: "fb",
      utm_medium: "paid_social",
    }).group,
    "Paid social",
  );
});

test("custom registration dates include the entire last WAT day and reject invalid ranges", () => {
  const result = datePolicy.trainingDateFilter({
    period: "custom",
    start: "2026-12-29",
    end: "2026-12-30",
    q: "sample",
  });
  assert.equal(result.error, "");
  assert.deepEqual(
    result.where.values
      .filter((v) => v instanceof Date)
      .map((d) => d.toISOString()),
    ["2026-12-28T23:00:00.000Z", "2026-12-30T23:00:00.000Z"],
  );
  assert(result.where.sql.includes("r.createdAt < ?"));
  for (const dates of [
    { start: "2026-12-30", end: "2026-12-29" },
    { start: "2026-02-30", end: "2026-03-01" },
    { start: "2026-12-30" },
  ]) {
    const invalid = datePolicy.trainingDateFilter({
      period: "custom",
      ...dates,
    });
    assert(invalid.error);
    assert(invalid.where.sql.includes("AND 1=0"));
  }
});
test("today uses WAT midnight and all time leaves dates unrestricted", () => {
  const now = new Date("2026-12-30T23:30:00Z");
  assert.deepEqual(
    datePolicy
      .trainingDateFilter({ period: "today" }, now)
      .where.values.filter((v) => v instanceof Date)
      .map((d) => d.toISOString()),
    ["2026-12-30T23:00:00.000Z", now.toISOString()],
  );
  assert(!datePolicy.trainingDateFilter({}).where.sql.includes("createdAt"));
});
test("one date and search scope reaches registrations, totals, emails, sources and failures without extra queries", async () => {
  const queries = [];
  await page(
    true,
    queries,
    100,
  )({
    searchParams: Promise.resolve({
      period: "custom",
      start: "2026-12-29",
      end: "2026-12-30",
      q: "fixture",
    }),
  });
  const scoped = queries.filter((sql) => sql.includes("r.createdAt >="));
  assert.equal(scoped.length, 5);
  assert(
    scoped.every(
      (sql) => sql.includes("r.createdAt <") && sql.includes("LIKE"),
    ),
  );
  assert.equal(queries.length, 8);
});
