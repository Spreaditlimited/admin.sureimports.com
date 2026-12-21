# Unified admin activity log

Implemented locally on 21 December 2026. No application deployment or production database migration has been performed for this work.

## Where to review

- Super admins: `/dashboard/admin/activity`, also linked in System & Settings.
- Existing shop order modal: super-admin-only View order activity link.
- Licence: `/dashboard/settings#ncc-licence`, read-only for every role.
- Licence certificate: `/api/admin/licence/certificate`, authenticated Settings view access.

## What is recorded

The shared route recorder covers the admin API handlers listed in `lib/activity/coverage.json`: mutations and relevant downloads/mutating GETs. `lib/activity/action-coverage.json` lists the server actions covered by the same recorder, including consultations, supplier verification, corporate sourcing, report reviews, social operations, SEO operations and uploads. Successful admin sign-ins are recorded explicitly; sign-out uses the route recorder. Anonymous failed sign-ins remain outside this admin-identity timeline. Payment-provider webhooks and customer/public invoice routes are not attributed to human admins. Cron calls without an admin session continue through their own secret authentication and existing module histories.

The recorder resolves identity from the verified admin session, retaining admin ID, name/email snapshot, operation, time, area, safe reference and limited operational metadata. It does not persist request bodies, passwords, API credentials, OTPs, cookies, CAPTCHA values or authorization headers. Limited allowlisted identifiers/states and provided field names are retained. Multipart file contents are not copied into the log. Shop status changes capture previous/new states; dedicated IMEI history retains its authoritative before/after records.

Requests and outcomes are separate insert-only application records. A durable start record is required before the covered operation runs; an audit-storage failure blocks starting that operation. Sign-out still succeeds if audit storage is unavailable. Failure after an operation but before outcome storage leaves an Unconfirmed record; the action is not reported as rolled back or safe to repeat. Existing financial state should be checked before retrying such an operation. HTTP 200 business-error payloads and `{ok:false}` server-action results are classified as failures. Framework redirects are retained as redirects and rethrown normally. Nested helpers do not create duplicate top-level action records.

Succeeded means the handler completed successfully, not that a bank transfer, customer inbox delivery, or other asynchronous external process has independently completed.

## Historical records

The unified reader also includes the existing phone identifier, invoice, warranty-admin, refund, vehicle-admin and wholesale-admin histories. It reads these in place; no history is fabricated or rewritten. Rows without an attributable admin remain labelled with the recorded identifier or an unspecified actor. General new action records and older detailed module events are explicitly labelled as separate record types, and may both describe parts of the same operation.

Server-side page/API guards allow only `superadmin` and `L1`. Ordinary roles cannot obtain the history by manually requesting the API. The UI is read-only and has no edit/delete endpoints. These are application audit controls, not tamper-proof storage against someone with direct database administrative privileges.

## Design and query behaviour

The screen follows the existing shared admin foundation: readable rows, restrained status badges, date/admin/area/outcome/reference filters, a detail drawer, WAT timestamps and keyboard focus containment. Mobile filters collapse to make the timeline accessible immediately. Shop stored status codes render with their customer-facing Arrived/Delivered labels.

The timeline uses one bounded UNION query per page with keyset pagination, no OFFSET or whole-history count, and at most 51 candidates per available source. Actor options load initially, not for every row. Source-table discovery is cached briefly. Six online date indexes support the historical sources; native request indexes support time/admin/area. Local integration measured one SQL query for a warm filtered timeline, approximately 1ms on the local preview. This is not a production latency benchmark.

## NCC licence and certificate

`config/ncc-licence.json` in the main repository is canonical; the admin has an identical copy. It is maintained centrally from the issued certificate. Admin Settings provides no edit controls or write API, including for super admins. Both receipt generators use this record's licence number.

Verified licence: NCC/CL/S&I/2026/001310, SURE IMPORTERS LIMITED, Sales and Installation of Terminal Equipment, effective 21 December 2026. The certificate lists no expiry date and states that it remains in force unless de-registered under the Act and licence conditions.

The original downloaded PDF was uploaded to authenticated Cloudinary raw storage with overwrite disabled. Its SHA-256 and byte length are recorded in the central configuration. The protected certificate route obtains an expiring signed download on the server, checks the file against the verified original and streams it with private/no-store headers. No Cloudinary signing credentials or signed download URL are exposed to the browser. Certificate viewing is audited. No PDF binary or credentials are committed to Git.

No NCC registration integration or public/third-party IMEI service has been added.

## Validation and release

Main and admin builds, schema validation, TypeScript, targeted lint and design-foundation checks passed. Tests cover redaction, business outcomes, unchanged original handlers, server-action preservation, anonymous/ordinary-role rejection, failure before operation start, unconfirmed outcomes, nested action deduplication, cursor/date validation, historical aggregation and receipt regressions. Chrome desktop/mobile checks verified filters, detail rendering and the actual certificate viewer. The isolated local database contains clearly labelled QA activity; no test operation was run against production.

The migration `20261221153000_admin_activity` adds two tables and six online indexes, with no edits to existing financial/order records. It is applied only to the isolated preview. Apply it through `scripts/apply-admin-activity-migration.cjs` in the main repository before activating the approved application release. The script verifies database scope, migration checksum and completion state. Production requires a separate explicit owner-approved release, live Git commit reconciliation, committed pushes and verification of hosting Git source/SHAs.

Repeatable checks:

```
# Main repository
node --env-file=.env.development.local scripts/apply-admin-activity-migration.cjs --apply
node --env-file=.env.development.local scripts/test-shop-devices-local.cjs

# Admin repository
node --test --experimental-transform-types tests/activity-policy.test.mjs
node --test tests/activity-coverage.test.cjs
node --env-file=.env.development.local scripts/test-admin-activity-local.cjs
```
