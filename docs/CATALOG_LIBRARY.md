# Catalog library

The catalog manager lives at `/dashboard/catalogs`. Both the page and every API endpoint require a current super admin (`superadmin` or `L1`) record from the admin database. Granting a regular admin supplier-intelligence permissions does not grant catalog or supplier access.

## Data separation

- `catalog_library`: customer-facing metadata, publication status, reviewed edition assets and concurrency version.
- `catalog_supplier_private`: supplier company, contact values and source/page evidence, private notes, original filename, checksum and authenticated original asset.
- `catalog_audit`: actor and mutation history.

Public website queries explicitly select public fields; they never join supplier records. New original, PDF and cover uploads use Cloudinary authenticated raw assets. Files above 19 MB are stored losslessly as private parts with a validated private manifest, avoiding the per-asset storage limit. Downloads stream the original bytes as one complete document. Only a published, reviewed edition can be streamed through the public download/cover endpoints. An original is never selected by those endpoints. Public responses and file streams use no-store caching. Managed covers bypass Next image caching so archiving does not leave a cached public cover route.

Supplier fields can be left blank. The admin displays “Supplier details pending” and allows contacts to be completed later. Missing supplier information is never invented or included in a customer response.

## Edition workflow

1. Save customer metadata and private supplier details.
2. Attach the original, redesigned PDF and PNG cover; set the PDF page count.
3. Review every page, pricing and privacy. Uploading any file returns the edition to DRAFT and clears review approval.
4. Explicitly approve the review and select PUBLISHED when publication is authorized.
5. ARCHIVED removes the managed catalog from listing, detail pages, sitemap, download and cover access. A draft/archived override does not resurrect the previous static catalog.

Uploads have a 150 MB limit, are checked against the Cloudinary resource, and are streamed for checksum and file signature verification before attachment. Edits and uploads reject stale versions instead of overwriting concurrent work. Original SHA-256 checksums are retained.

Pricing for the November 2026 intake: supplier price multiplied by 1.20, shown in USD and RMB at the verified intake rate of USD 1 = RMB 7. Round each displayed currency independently to two decimal places. Prices exclude shipping and clearing. PDF editions are dated snapshots, not live exchange-rate quotations; a rate change requires a regenerated edition. The markup is an internal rule, not customer-facing copy.

## Release preparation — not deployment approval

Owner approval for a specific release is required. Code deployments must originate from committed code pushed to the approved Git integration branch; never deploy a working tree directly.

Before the approved release, reconcile the currently deployed commit and source with Git and preserve unrelated local work. Apply the reviewed catalog migration in the shared database as a coordinated release step. It also imports metadata for the 24 existing published catalogs, retaining their current public files; those files' prices are not recalculated by the migration. The previous static list remains the fallback only when the catalog table does not yet exist. Other database errors fail closed.

Private import manifests and supplier exports must remain outside Git. The importer defaults to validation only:

```
node scripts/catalogs/import-drafts.mjs --manifest=/absolute/private/import-manifest.private.json
```

After explicit approval for uploads/database import, load the approved environment securely, set `CATALOG_IMPORT_ACTOR` to the super admin pidUser, and add `--apply`. It uploads authenticated files and creates DRAFT records only. Existing slugs are skipped to preserve concurrent work. It never publishes catalogs or deploys code. Review and publish through the admin only when authorized.

## Validation

- `node --test tests/catalog-library.test.mjs` in admin covers role access, publication gates and invalid metadata.
- The website's `tests/catalog-library.test.mjs` covers explicit public projection, legacy preservation and suppression of draft/archived/unreviewed editions.
- Run TypeScript and scoped ESLint checks in both repositories before release.
- Verify the complete authenticated workflow against the migrated database after the approved release: super admin create/edit/upload/download/publish/archive; regular-admin and anonymous denial; public absence of supplier fields and originals; stale-edit conflict; draft/archived download denial.
