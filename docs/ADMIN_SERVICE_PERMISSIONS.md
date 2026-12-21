# Assignable service permissions

Prepared locally on 21 December 2026. Not deployed; production permissions unchanged.

`lib/accessControl.ts` exports one `ADMIN_SERVICES` registry containing every assignable service key, owner-facing label and initial dashboard route. Manage Admin, Add Admin, permission-save/create API allowlists and initial navigation derive their lists from it. Existing intentionally super-admin-only areas retain that policy.

Deliveries is independently selectable in Manage Admin and Add Admin. Its workspace, sidebar and general-delivery read/write endpoints require `deliveries`. Shipping Only no longer implicitly supplies that permission. Store-order inline booking retains Store Management access. Linked Shipping Only, Procurement and Store orders still require their respective service permissions; booking a courier charge additionally requires Dashboard & Payments. Delivery-only access does not expose linked order details without their source permission. Removing Deliveries blocks its workspace and direct-delivery API actions.

The additive migration `20261221213000_deliveries_admin_permission` copies existing Shipping Only view/edit rights into explicit Deliveries rows once. Existing explicit Deliveries rows, including revoked rights, are preserved. It changes no roles, original permissions, orders or payments. Apply it before releasing this permission split, then grant/revoke Deliveries normally in Manage Admin. Local validation must cover repeat execution and view-only rights.

For each future operational service, add its registry entry, map its route and sidebar item, guard reads/mutations, and run `tests/admin-service-access.test.cjs` plus actual assign/revoke checks. Shared order resources and money approvals retain separate authorization. Never use an unrelated service key merely to make a new page visible.

## Local validation

The focused migration is applied only to the isolated local preview. Synthetic fixtures verified inherited view-only rights, preservation of an explicit denied Deliveries row and safe repeat execution. The real local permission API verified super-admin assignment and persistence, revocation, denial of self-escalation and isolation of linked order searches. Synthetic admins were removed after review; no real delivery, charge or production permission was changed.

Run `node scripts/test-admin-service-permissions-local.cjs` for the guarded local API checks. It reads only `.env.development.local`, refuses other databases, and removes its synthetic admins by default. It never books a shipment or sends email. `node --env-file=.env.development.local scripts/apply-deliveries-permissions-migration.cjs --apply` applies only this migration locally; rerunning it preserves later permission changes.

Eight service authorization tests, three existing activity coverage checks, the shared design check and the production build with TypeScript passed. Native Chrome review confirmed the separate Shipping Only and Deliveries controls in Manage Admin on desktop and Add Admin at 386px mobile width. Existing shared button, field and grid styles are retained.
