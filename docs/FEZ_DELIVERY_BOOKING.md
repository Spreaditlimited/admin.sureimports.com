# Fez delivery booking

The existing Fez warranty pickup/redelivery integration was released with creation and callbacks disabled. Live account authentication and rate requests had passed. Outbound shop and standalone deliveries were not implemented in that release.

The new shared admin workspace is `/dashboard/shipping-only/deliveries`, labelled Deliveries. It supports standalone parcels and staff-entered related references for procurement, shipping and other orders. Related references are descriptive references, not automatically verified links or imported order data. Shop orders retain a booking panel inside their order details; the shared workspace also lists accessible shop delivery records.

Both routes use the same durable quote, charge approval, single creation attempt and reconciliation worker. General delivery drafts do not fabricate shop sales, receipts, payments or phone records. Phone/arrival checks apply to bookings made against shop orders. Shop bookings cover the complete order in one parcel; partial fulfilment is outside this first version. All shop lines must be Arrived, with all required phone IMEIs saved, before booking. Changes invalidate a quote and pending/uncertain bookings block status and IMEI changes, including access through an individual sale reference.

## Controls and data

- General deliveries: Shipping Only view/edit permissions. Shop delivery records: Store Management view/edit permissions. Approving charges additionally requires Dashboard & Payments edit permission. Super admins retain established access.
- Staff review pickup and recipient name, phone, full street address, city and Nigerian state. Email is optional. Confirm packed whole-kg billable weight, declared NGN value, contents and optional instructions. No guessed weights, recipient contacts or addresses. Pickup defaults come from existing FEZ*RETURN*\* company settings, but are editable per parcel.
- The authoritative Fez total expires after 30 minutes. Booking rechecks the account, frozen payload, shop order snapshot, IMEIs and current carrier cost. An increase stops before spend. The admin must explicitly confirm the exact charge and the complete parcel.
- Quote and booking requests have idempotent request keys and one active job per delivery/order. A leased worker serialises processing. The attempted boundary is persisted before POST /order. An ambiguous result stays blocked and is searched by the original reference. It never blindly repeats creation, even following timeouts or lease expiry.
- Confirmed tracking is retained in delivery records. Polling and staff refresh use the same tracking/reference. Delivered carrier status cannot regress to older progress. Once authenticated tracking reports Delivered, the worker marks all linked main-store items Delivered (stored as COMPLETED) in the same transaction as a system activity entry and carrier event. It rechecks the booked order snapshot and phone IMEIs; changed orders or missing IMEIs retain the carrier confirmation and show a review warning instead of bypassing those checks. Duplicate confirmations do not duplicate the status change or audit entry. Other carrier statuses never complete the order. Standalone parcels inherit the reported carrier status without creating or modifying a store order. Customer payments, warranty entitlements and claims are not changed by this worker.
- Cancelling an unbooked local quote does not cancel a carrier shipment. Attempted/confirmed/uncertain bookings cannot be discarded to create another. Actual carrier cancellations and exceptional replacement shipments require manual carrier reconciliation.
- Admin actions enter the unified activity log. Durable carrier events retain quotation/booking/tracking outcomes. General activity entries omit recipient addresses, phone numbers, credentials and raw carrier responses.
- The existing webhook integration remains warranty-only and inactive pending live callback verification. New outbound deliveries use authenticated polling; no unverified callback is trusted or required for the first booking test.

## Configuration

Reuse the main site's existing FEZ*ENVIRONMENT, FEZ_BASE_URL, FEZ_USER_ID, FEZ_PASSWORD, FEZ_ORG_SECRET_KEY, FEZ_RETURN*\* and CRON_SECRET. Carrier credentials remain on the main site. Admin uses its existing FEZ_INTERNAL_SECRET and FEZ_SERVICE_URL for authenticated private processing.

New independent switches, default disabled:

- Main + admin: `FEZ_DELIVERIES_ENABLED=1` enables this delivery service.
- Main + admin: `FEZ_DELIVERY_BOOKING_ENABLED=1` permits explicitly approved charges. This is enabled for the owner-approved production release after a successful real booking.
- Admin: `NEXT_PUBLIC_FEZ_DELIVERIES_ENABLED=1` shows the store-order booking panel. Shared delivery workspace also requires the service switch server-side.

These do not enable warranty shipment creation. Local development defaults to enabled quoting and disabled booking. The owner-approved live test enabled creation only for its scoped one-shot process. Admin's ignored local configuration has company pickup defaults, but no carrier password or organization secret.

Main routes: `/api/internal/fez/shop-config` and the existing private `/api/internal/fez/process` with `scope: shop`. Both require the shared internal authorization. A new authenticated `/api/cron/shop-deliveries` runs a bounded worker every five minutes independently of warranty email/intake switches. Admin routes: `/api/deliveries` and `/api/deliveries/request`. A local quote-only helper (`node --env-file=.env.local scripts/dev-fez-delivery-quotes.cjs`) can serve queued rates without starting a second web server; it forces booking off, blocks creation endpoints and only writes to the isolated preview database. It exits after 20 minutes. This helper is not production scheduling.

## Additive database changes and release

Both repositories contain matching migrations and Prisma models. Apply `20261221180000_shop_fez_deliveries` and then `20261221183000_general_fez_deliveries` through the guarded helpers. They add booking jobs, carrier events, a worker lease and general delivery references. The owner approved the production release after the live test succeeded. Apply the additive migrations before the Git-integrated builds, configure carrier secrets on the main site and private service access on admin, and preserve the confirmed test shipment as BOOKED with its original reference, tracking ID, attempt boundary and event history. Do not copy synthetic QA drafts or create the shipment again. A release must use committed Git pushes and hosting Git integration, with live-commit reconciliation first.

## Verification

Sixteen isolated workflow checks use simulated creation, covering explicit routes, optional email, whole-kg validation, request idempotency, charge permissions/amount, concurrent workers, uncertain recovery, price increases, changed orders/accounts, missing IMEIs, frozen edits, arrival gates, expiry, tracking regression and standalone parcels without shop/payment fabrication. Synthetic test orders clean up after the run. Existing warranty protocol checks remain required.

Actual production-account authentication succeeded. A 1 kg Lagos-to-Lagos rate lookup returned ₦2,951.16 using the existing account; it only transmitted authentication and pickup/destination states plus weight. No actual customer recipient details were sent. No shipment was created, payment made or courier charge incurred. It is not a confirmed Victoria Island shipment price for an unspecified parcel.

The original incomplete Victoria Island draft was not booked. The owner instead supplied a Lagos parcel and recipient, approved the exact quote and authorised the successful booking. A real create request subsequently succeeded with explicit owner approval, and the owner confirmed the wallet debit. The resulting tracking reference is preserved in private operational records. Live carrier tracking lookup was verified against the actual order envelope and returned Pending Pick-Up; real pickup/delivery events and webhooks remain unverified until the carrier reports them.

References reviewed: [Fez create](https://fez-delivery-co.gitbook.io/fezcorporate-api-docs/api-endpoints/orders/create), [Fez rates](https://fez-delivery-co.gitbook.io/fezcorporate-api-docs/api-endpoints/orders/fetch-delivery-cost), and existing `FEZ_WARRANTY_SETUP.md`.

## Public tracking

`/track` separates International shipment (existing China-to-Nigeria tracking) from Local delivery (Fez, within Nigeria). Local results use `/track/local/<tracking-number>` and `/api/tracking/local/<tracking-number>`. A single indexed lookup returns an explicit public allowlist: tracking number, carrier, progress, current status and check time. Recipient details, addresses, parcel contents/value, payment information and proof of delivery are never exposed. Public lookups do not call Fez; the authenticated worker refreshes saved progress.
