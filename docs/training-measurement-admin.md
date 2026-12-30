# Training registration measurement in admin

Route: `/dashboard/training`. Uses the existing assignable **Training & Registrations** service. Read access (or edit access) is required before any page query. Existing attendance and room actions retain edit permission. This adds no new service, API endpoint, resend action or permission grant.

The snapshot is all dates and covers the entire programme, independently of the latest 100 records or a name/email search. Top cards distinguish people registered from email messages queued, sent and needing review. The source breakdown preserves unlabelled, unknown and optional-tracking-off buckets. It does not infer paid conversions from a social referrer. The Meta panel reports server acknowledgments, not ad-attributed results.

Opening a registration shows saved campaign labels, consent, delivery attempts, safe failure codes, acknowledgment time and receipt/event references. Ten-minute-old pending or sending records are flagged for review. Missing measurement records remain unknown rather than failed or organic. Empty historical diagnostic fields are omitted. Registration and email controls stay available if measurement reads fail.

Measurement adds two bounded database reads: a primary-key batch for the visible records and a grouped snapshot query. There are no per-registration database requests or browser tracking calls. Displayed source labels are allowlisted and bounded. Raw personal-data payloads and click IDs are not exposed.

The underlying `training_measurement` table was installed by the main website release `cc4ef14538a9cf592c400368e8e2fa0c13514c6b`. No new migration is needed for this admin change. No historical sources or acknowledgments are fabricated.

Local preview uses the isolated database. Six clearly labelled synthetic registrations exercise WhatsApp, paid and organic social, missing consent, provider failure, a stale in-flight event and missing historical records. Mock receipts are local fixtures only; no Meta calls, real email, orders or payments are created for this review.

Checks: `node --test tests/training-measurement.test.cjs tests/training-access.test.cjs`, TypeScript, targeted ESLint, `node scripts/design-system/check.mjs`, the grouped SQL query on the isolated database, and signed-in desktop/mobile visual review. Deployment requires separate owner approval and committed Git pushes through the hosting integration.
