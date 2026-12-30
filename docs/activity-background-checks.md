# Activity log background checks

Production investigation found distinct stored actor IDs and names for Tochukwu, Favour and Francis. The newest page was dominated by the procurement assistance panel's 15-second GET polling, recorded as downloads. The owner had 1,286 such request records at the time of inspection; Favour and Francis also had polling records. These are request counts, not counts of completed business changes.

The ordinary view now excludes only historical `Admin action` records with the exact `/api/procurement/assistance` route and `GET` method. **Include background checks** restores them with the existing actor/date/source filters and pagination. Stored records and names remain unchanged. No activity is relabelled or deleted.

New assistance list polling is not audited when nothing expires. Automatic expiry retains an explicit `withAdminActivity` boundary at `/api/procurement/assistance/expire`, before its transaction. A missing actor or failed audit insert prevents the expiry write. The handler retains procurement view permission, original expiry/release behaviour and its response. Mutation counts and case references are recorded without customer notes or credentials. No new public endpoint is exposed.

The read-only GET was removed from the mutation-body coverage snapshot because its audit boundary now covers only conditional expiry. `tests/activity-background-checks.test.cjs` directly verifies no-op reads, denied access, audited expiry, failure-closed writes, actor separation and historical-record filter behaviour. All other mutation coverage entries remain unchanged.

No production database mutation or history cleanup is part of this fix. Deployment requires separate approval.

Baseline verification note: before these changes, `tests/activity-coverage.test.cjs` already failed its invoice-payments handler hash check at live commit `806eb82`. That existing snapshot mismatch is outside this fix; the other two coverage checks pass. The five new regression tests, four policy tests, TypeScript, targeted ESLint and foundation checks pass.
