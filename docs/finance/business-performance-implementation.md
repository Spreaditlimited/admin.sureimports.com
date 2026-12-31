# Business performance: local implementation and operating guide

31 December 2026. Implemented locally; not pushed, deployed or migrated on production.

## Location and access

Admin → Financials → Business performance (`/dashboard/business-performance`). Local review: http://localhost:3035/dashboard/business-performance. The preview uses an isolated database and illustrative records; its totals are not Sure Imports' actual earnings.

`business_finance` is registered in the shared service catalogue used by Add Admin and Manage Admin, with matching sidebar, page, API and CSV permissions. View and edit are separate; existing non-super admins receive no automatic grant. Reopening a closed month additionally requires super-admin status. Access to an existing order's own page continues to follow its existing service permission.

## Daily operating sequence

1. **Rates & costs:** record dated RMB purchase quotes and carrier air/kg or sea/CBM rates. Supply provider, currency, date, route, clearing coverage and any minimum/surcharge notes. The current customer sell rate is read from existing Exchange Rates settings. The displayed spread is indicative, not realised profit.
2. **RMB & freight:** record the actual RMB acquired and total NGN paid, including acquisition/transfer fees once. One batch can fund one or many orders. Record freight bills separately, with actual total NGN settlement, original currency/amount, kg or CBM, clearing coverage, reference and evidence. Batch balances represent unallocated accounting cost, not a bank account or physical wallet balance.
3. **Reconciliation:** select an existing paid reference from the work queue or enter a procurement, invoice, shop, vehicle or Group Buy reference. Enter the actual customer charge breakdown after refunds, separating included tax. Supply the sell-rate snapshot actually charged. Complete and review direct product, buyer, freight, domestic, delivery, affiliate, payment and other costs; unknown values can remain blank in a draft.
4. Allocate RMB quantities from actual funding batches to product principal, buyer remuneration and domestic transport. Allocate each shipment's kg/CBM from the appropriate freight bill. Cumulative proportional allocation preserves every kobo and rejects over-allocation. Multiple bills/batches can fund a reconciliation. Explain minimums and exceptions in allocation evidence. Recover unused allocations through a documented withdrawal.
5. **Review contribution** previews the components and any missing information. Confirmation requires a fresh preview matching the current draft, allocation and payment/refund facts. The reviewed figure enters the reporting journal only after confirmation. Fulfilment evidence is an operator attestation; recording a payment alone does not automatically recognise a sale.
6. **Expenses & close:** record overheads with unique evidence references, then reconcile and close a completed month. Closing protects this journal, but does not certify the completeness of the whole company's accounts. Document remaining gaps before closing. Super admins can reopen with an audited reason.

## Earnings definitions

- **Reconciled net sales:** the reconciled customer charge components, excluding tax. Includes goods sold; it must not be read as Sure Imports' service-fee income alone.
- **Product trading margin:** product selling amount minus product principal valued at its recorded customer sell-rate snapshot. With a directly recorded NGN product cost, it is selling amount minus that actual cost.
- **Exchange margin:** customer-rate value of allocated product RMB minus actual allocated acquisition cost. It is separated from product margin, not added again to an already inclusive margin.
- **Purchasing fee contribution:** recorded service fee less buyer remuneration, affiliate commissions, processing fees and other recorded direct costs. This shared deduction bucket can be negative on retail sales that have no separate service-fee charge.
- **Domestic margin:** domestic transport charged minus allocated actual domestic cost.
- **Shipping contribution:** delivery/freight charged minus allocated actual freight and additional last-mile delivery costs. If delivery is bundled in the gadget selling amount, this component can be negative while the sale's total contribution remains positive.
- **Contribution:** net sales minus recorded actual direct costs, before operating overheads. Overheads are separately recorded. The screen does not label an incomplete subset as whole-company net profit.
- **Gadget planning guide:** RMB 500 minus RMB 150 = RMB 350 per phone; RMB 750 minus RMB 200 = RMB 550 per laptop, before other costs. Configurable assumptions do not change shop pricing or historical costs.
- **Corporate invoices:** use actual documented costs, not an assumed 20% margin.
- **Group Buy:** retains the recorded service charge and forbids procurement buyer commission. No additional 10% is added to an inclusive selling price. Campaign costing still needs to specify the basis of its fee.

## Safeguards

All financial writes are transactional and serialized through a small finance-control row. Exact decimal arithmetic, idempotency keys and payload hashes protect retries and shared allocations. Sale identities deduplicate invoice-linked procurement and invoice-created shop sales. A source-link change or payment/refund change invalidates the confirmation preview. Actual foreign-currency customer receipts require documented gross NGN settlement; today's exchange rate is never substituted.

Confirmed journal entries remain unchanged. Corrections create linked reversals in an open period, then a replacement if needed. Replacements inherit the original cost allocations without consuming the funding balance a second time. Allocations supporting a confirmed replacement cannot be withdrawn until that sale is reversed. Full-refund reconciliations can retain unrecovered actual costs as negative contribution where a historical payment is evidenced. Refund changes after confirmation are flagged for review; they are not silently applied to closed figures.

Quotes and unused draft allocations can be withdrawn with reasons. Audit history preserves the original record and the acting admin. A month close stores a journal checksum and scope acknowledgement. All exports are permission-protected, private/no-store, period filtered, limited to 10,000 entries and protected against spreadsheet formula injection.

## Coverage and deliberate limits

The paid-reference queue is the latest 50 eligible references across procurement, invoices, shop and Group Buy; vehicle references may be entered directly. It is a work queue, not a revenue total. Historical charges and costs are operator-reconciled against source evidence. No historical actuals are fabricated, no current catalogue price overwrites a sold price, and no automated historical profit backfill has been run.

Growth shows registrations in the selected period, their first recorded paid-order conversion within 30 days, still-open conversion windows, orders receiving their first payment, paying customers and returning customers. Part-payments count as payment activity. Invoice-linked procurement is counted once. These operational measures cover the enumerated source systems; they do not infer attendance, advertising attribution, complete vehicle activity or audited revenue recognition. Monthly targets are displayed as targets rather than prorated promises.

This module is an actual-cost and contribution register. It does not replace the existing Payments page, accounting general ledger, bank reconciliation, inventory ownership ledger, cash-flow statement, customer refund ledger or supplier-payables workflow. It does not automatically send funds to buyers or pay suppliers. Direct cost and fulfilment evidence must still be entered and reviewed. New categories or automatic service integrations should preserve these boundaries.

## Validation completed locally

- Ten calculation/policy tests: strict decimal parsing, exact rounding, Nigeria month boundaries, distinct fee/FX/freight components, corporate and gadget calculations, Group Buy exclusions, refund losses and preservation of missing draft costs.
- Isolated database integration: retry idempotency, source deduplication, concurrent balance protection, unchanged historical journal after rate changes, fresh-preview requirement, foreign settlement evidence, fully refunded sale with retained costs, inherited replacement allocations, later-period reversals, close/reopen controls and CSV output/injection protection. Existing payment/refund/wallet counts remain unchanged.
- HTTP checks through actual admin middleware: anonymous denial, shared Manage Admin permission saving, view-only restrictions, assigned editing, CSRF origin rejection, retry safety, revocation and super-admin access.
- Measured read queries per section: overview 7; rates 4; funding/freight 3; reconciliation 6; growth 3; expenses/close 4. No per-order query loop. These are query counts against local representative data, not production latency/load benchmarks.
- Desktop and 390px mobile visual review; light/dark themes; native rate form save; audited withdrawal dialog; incomplete-cost confirmation feedback.
- Admin production build/type checking, design foundation check and Brevo egress guard passed. Both Prisma schemas validate. Additive migration applied only to isolated local MySQL.

## Release procedure

The additive migration is `20261231160000_business_finance`, mirrored in main and admin. It creates seven finance tables and seeds only configuration/control records; it does not modify existing financial tables. Preview fixtures and credentials are not a production migration and must never be copied to production.

Before an expressly approved release, reconcile each live deployment commit with Git. Check migration history and use one authorised migration owner to apply the additive migration once to the shared database; validate the seven tables and defaults. Deploy committed code through Git integration only. Existing finance pages remain independent; this screen reports unavailable if its migration/configuration is missing. Start with a small set of genuine, evidenced reconciliations and review their totals before wider operational adoption. No production changes or push are authorised by the current implementation request.
