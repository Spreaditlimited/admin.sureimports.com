const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript");
require.extensions[".ts"] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    f,
  );
const {
  filterFinancialRecords,
  pageFinancialRecords,
} = require("../lib/financials/record-view.ts");
const records = Array.from({ length: 61 }, (_, i) => ({
  id: i,
  status: i % 3 === 0 ? "PENDING" : "COMPLETED",
  source: i % 2 ? "invoice" : "ledger",
  reference: "PAY-" + i,
  serviceName: i % 2 ? "Invoice payment" : "Shipping fee",
  serviceType: "ORDER",
  paymentMethod: "BANK_TRANSFER",
  customer: {
    name: i === 60 ? "Ada Okafor" : "Customer " + i,
    email: i === 60 ? "ada@example.test" : "preview" + i + "@example.test",
    phone: "080" + String(i).padStart(8, "0"),
    pidUser: "USER-" + i,
  },
}));
test("search and status filter complete history, including records beyond page one", () => {
  const selected = filterFinancialRecords(
    records,
    "ALL",
    " ADA@EXAMPLE.TEST ",
    { ledger: "LineScout" },
  );
  assert.deepEqual(
    selected.map((r) => r.id),
    [60],
  );
  assert.deepEqual(
    filterFinancialRecords(records, "PENDING", "ada", {}).map((r) => r.id),
    [60],
  );
  assert.equal(
    filterFinancialRecords(records, "COMPLETED", "ada", {}).length,
    0,
  );
  assert.ok(
    filterFinancialRecords(records, "ALL", "LineScout", {
      ledger: "LineScout",
    }).every((r) => r.source === "ledger"),
  );
  assert.deepEqual(
    filterFinancialRecords(records, "ALL", "PAY-60", {}).map((r) => r.id),
    [60],
  );
  assert.equal(records.length, 61, "filter never changes source totals");
});
test("pagination preserves full export matches, ordering and safe empty/last pages", () => {
  const exportMatches = filterFinancialRecords(records, "ALL", "", {});
  const first = pageFinancialRecords(exportMatches, 1),
    second = pageFinancialRecords(exportMatches, 2),
    last = pageFinancialRecords(exportMatches, 99);
  assert.equal(exportMatches.length, 61, "exports retain all matches");
  assert.equal(first.visibleRows.length, 25);
  assert.equal(second.visibleRows[0].id, 25);
  assert.equal(last.currentPage, 3);
  assert.equal(last.visibleRows.length, 11);
  assert.equal(
    new Set(
      [...first.visibleRows, ...second.visibleRows, ...last.visibleRows].map(
        (r) => r.id,
      ),
    ).size,
    61,
  );
  assert.deepEqual(pageFinancialRecords([], 99), {
    pages: 1,
    currentPage: 1,
    visibleRows: [],
  });
  assert.equal(pageFinancialRecords(records, 0).currentPage, 1);
});
