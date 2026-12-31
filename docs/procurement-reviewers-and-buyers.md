# Procurement: Reviewer and Buyer

Both roles use `/dashboard/procurement`. Existing `procurement` permissions now display as **Procurement · Reviewer** and retain their existing meaning. `procurement_buying` is a separate, exclusive Buyer assignment in Add/Manage Admin. Other services cannot be selected alongside Buyer because they can expose customer data. Super admins retain full access.

Buyers see unclaimed approved orders and their own active assignments. They cannot access drafts, pending review, customer contacts, delivery addresses, payments, assistance cases, exports, other buyers' assignments or shipping/completed lifecycle screens. Server projection, route authorisation and a fresh-per-request buyer boundary on legacy admin endpoints enforce this. Product instructions/team notes redact contact-like text; staff should never add customer details to internal purchasing instructions.

The existing pending-review `pidAdmin` claim remains the reviewer. Purchasing has a separate assignment, optimistic revision and append-only history. Claims hold a shared settings lock, then lock the buyer before the order, enforcing the Super Admin-configured active-order limit even across simultaneous requests (default five). Holds retain capacity. Only Warehouse Manager verification of all goods and measurements releases a committed buyer; reviewer completion and shipping changes cannot bypass it. Unfunded/unsubmitted claims can be released with a reason. Revoking access retains responsibility for funded or dispatched goods.

See [Buyer actuals, funding and warehouse verification](./procurement-operations.md) for the extended workflow, role permissions, immutable RMB funding records, supplier receipts and 24/48-hour reminders.

## Local/release migration

1. Apply `scripts/procurement-purchasing.sql` before releasing code. Then apply `scripts/procurement-operations.sql` for its four additional tables. The migrations are additive; no existing order IDs, payments or customer data are rewritten.
2. Use `scripts/backfill-procurement-numbers.mjs --dry-run` to review current Approved orders, then `--apply` in the isolated local database. Production backfill requires release approval and a verified backup. Number current Approved orders oldest-first starting at 2001. Do not number drafts, pending or historic completed orders. Thereafter numbers allocate in the same transaction as first approval and never change or recycle. Existing approved orders are backfilled without emails. At production cutover, imported approvals use `LEGACY_REVIEW`, not an open claim: these orders remain permanently outside the new workflow and cannot be claimed, assigned or reopened. They retain their existing reviewer-led processing and manual shipping actuals. This prevents duplicate purchases of old in-flight goods.
3. For the production release, replace Eric Asamoah's `procurement`/`corporate_gifts` grants with Buyer only after verifying his account ID and permissions against the reviewed before-state. Preserve Favour Okorie, Francis Uzonze and super admin unchanged. Apply this account migration only as part of the approved production cutover and record it in the unified activity log.
4. Deploy only through an approved committed Git push. Approval notices are queued atomically per order/buyer; `after()` attempts delivery and the protected five-minute cron retries known failures. Ambiguous SMTP acceptance becomes REVIEW_REQUIRED, preventing automatic duplicate delivery. Use the existing transactional mail transport. Local tests must stub outbound email.

All new approvals notify enabled Buyers with view/edit access. Reopening an existing order preserves its number and does not create a second initial-approval email. A reviewer may assign an order directly to a buyer with capacity. Email delivery does not determine claim ownership.


## Verification and preview

Run `node --test tests/procurement-buying-policy.test.mjs` for access/role policy. Run `node tests/procurement-buying.database.cjs` for real SQL races and capacity, against the isolated local preview only. Numbers used by tests are never recycled.

`node scripts/seed-procurement-preview.cjs` adds synthetic Reviewer/Buyer accounts and six approved examples in that preview. It refuses production. Local-only sign-in: `buyer-preview@example.invalid` or `reviewer-preview@example.invalid`, password `Preview-Only-2026!`. These are explicitly disposable development accounts, not live staff credentials. No notification is sent during seeding.

With the admin server on port 3025, run `node tests/procurement-buying.http.cjs` for real HTTP authorisation/privacy/audit/revocation checks. `node tests/procurement-buying-email.database.cjs` and `node tests/procurement-buying-approval.database.cjs` use the real database and approval code with outbound transports stubbed. All refuse non-local databases. Buyer emails are disabled outside production unless explicitly enabled for controlled testing.
