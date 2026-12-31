# Buyer actuals, RMB funding and China warehouse verification

This extends the existing `/dashboard/procurement` page. No separate operational workspace is introduced. No bank transfer is initiated by this feature.

## Roles

* Reviewer (`procurement`) retains full order lifecycle/customer access, checks submitted costs and requests corrections. It does not implicitly grant warehouse sign-off or funding recording.
* Buyer (`procurement_buying`) is exclusive. Sees available approved orders and their own active purchasing assignments, without customer contacts. Provides actual product prices in RMB or USD, domestic delivery charges, and supplier tracking.
* Warehouse Manager (`procurement_warehouse`) is exclusive. Sees ordered specifications and dispatch allocations, records receipts/discrepancies and packed KG/CBM, resolves issues and verifies all goods. Customer contact fields and buyer bank references are excluded.
* Buyer Funding (`procurement_funding`) is separately assignable, and may accompany Reviewer. Records RMB already sent to or recovered from the buyer; it never creates a customer payment. Super admins have all of these capabilities.

## Financial records

Actual costs use four decimal places for unit prices and six for quantities/FX. Decimal integer arithmetic converts RMB/USD to final RMB cents. The buyer's 5% is calculated on product costs only, excluding domestic transport. A submitted costing stores its RMB-per-USD rate and a versioned cost snapshot. Subsequent rate changes do not change that version.

The paid customer order, original product prices and estimated shipping total remain intact. Domestic shipping's original estimate remains US$5. A supplier delivery charge can cover multiple products and is counted once. Explicit zero is valid for free delivery. Reviewer notes explain any variance; internal funding approval is not permission to charge the customer an extra product amount. Product-price differences require the existing customer-facing payment/refund agreement, rather than silently changing a paid order.

Funding is an append-only RMB ledger with a unique reference per order and the approved budget version. It records funds already transferred, not an API payout. Partial transfers reduce the remaining approved balance; duplicate references and overfunding are rejected. Revised supplier prices require a new submitted/approved costing. If costs fall after funding, the excess must be recorded as received back from the buyer before final warehouse verification. Prior budget versions are retained. These internal entries do not touch the customer `payments` table.

## Dispatch, receipt and release

One supplier dispatch can carry several products; an order can have several dispatches. Record courier/tracking, supplier, dispatch date and allocated quantities. Explain missing tracking instead of inventing a number. Unreceived dispatches can be corrected; received dispatches remain linked to their checks. Replacements are allowed for quantities the warehouse has rejected or confirmed missing. Accepted quantities across every dispatch may not exceed the original ordered quantities.

For each item the warehouse records received and accepted quantities, matching specifications and any problem. Problems need explicit resolution notes. Recording a resolution does not itself change accepted quantities. Final verification requires every original quantity accepted, all receipt issues resolved, final measurements, and fully reconciled approved funding.

Only warehouse verification frees the buyer's active-order slot. Reviewer handover and shipping-stage changes cannot bypass it. Unfunded, unsubmitted, undispatched claims can still be released/reassigned with a reason. Revoking Buyer access disables their actions immediately but retains responsibility for funded/committed goods until warehouse verification. Never return such an order to the unclaimed pool.

Packed measurements are recorded in KG/CBM. Shipping uses the order's configured unit. Per-device priced orders retain zero billable measurement; mixed orders record the billable measurement of other goods separately. The Reviewer shipping form reads the warehouse-verified billable measurement and approved domestic RMB cost. The server rechecks those records in the order-status transaction and ignores submitted replacement values. Confirmed zero domestic delivery is allowed.

## Audit and reminders

Every operational mutation has an optimistic revision, actor, append-only operation event and unified admin activity record. Funding entries retain their own recipient, version, amount, reference and recording actor. Normal final verification locks operational records.

Submitted costs notify reviewers; approved budgets notify Buyer Funding admins/super admins; new dispatches notify warehouse staff; warehouse issues notify the buyer/reviewers; final verification notifies the buyer/reviewers. The protected five-minute cron also queues deduplicated 24/48-hour funding reminders measured from claim, directed to the current responsible role. Ambiguous SMTP acceptance requires review instead of duplicate delivery. Local delivery is disabled unless explicitly enabled for a controlled, stubbed test.

## Local and release procedure

Apply `scripts/procurement-purchasing.sql`, then `scripts/procurement-operations.sql` before deploying this code. Both are additive. Run only against the isolated preview until the owner approves the release. Source schemas, existing paid records and staff permissions must be reconciled before production migration. The release numbers older Approved orders into `LEGACY_REVIEW`, permanently excluded from buyer queues, assignments, reopening and the new costing/warehouse gates. Existing approvals continue through their original reviewer-led process using manual actuals. Only approvals made after cutover use the new buyer and warehouse workflow.

Tests: `node --test tests/procurement-operations.test.mjs`; `node tests/procurement-operations.database.cjs`. All database tests refuse non-local targets and restore the local exchange-rate fixture after testing. No real email or transfer is sent. Production/preview hosting deployments remain express-approval, committed Git-push only.


Local preview seed: run `node scripts/seed-procurement-preview.cjs`, then `node scripts/seed-procurement-operations-preview.cjs` after copying verified public financial settings into the isolated preview. The latter supplies a draft costing, a budget awaiting funding, and a funded sample with a partial receipt/replacement. These are labelled synthetic and never initiate a purchase, transfer or email. Local-only logins: `buyer-preview@example.invalid`, `reviewer-preview@example.invalid`, `warehouse-preview@example.invalid`, `funding-preview@example.invalid`; password `Preview-Only-2026!`.

HTTP role tests: `node tests/procurement-operations.http.cjs`. Reminder/delivery tests: `node tests/procurement-operations-email.database.cjs` (stubbed transport). They verify separate Warehouse/Funding assignment, saving and revocation through the real Manage Admin API, customer-data exclusion, 24/48-hour role routing, duplicate prevention and stale-reminder cancellation.


## Buyer capacity

Super Admin → System Settings → Buyer order limit configures one shared limit for all buyers (1–100, default 5). The saved value drives claims, reviewer assignments and the displayed counters. Buyer approval notices and onboarding guides explain that the Super Admin may change it at any time. Lowering it never releases or reassigns existing orders; additional claims/assignments are blocked until capacity is available. On-hold assignments still count. Final warehouse verification remains the normal way to complete responsibility.

Apply migration `20261231120000_buyer_capacity` before releasing the code. It is additive and seeds the default without overwriting an existing setting. Settings saves are Super Admin-only, origin checked, revision protected and audited; claims take a shared settings-row lock to serialize cleanly against setting updates. The owner approved this release on 31 December 2026. The production migration was applied and verified with the existing limit of five; no existing orders or assignments were changed. Releases continue through committed Git pushes only.
