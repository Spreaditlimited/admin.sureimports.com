# Sure Imports admin UI harmonization — 21 December 2026

Local implementation. No commit, push, hosting build, production database change, courier booking or customer email was made for this UI task.

## Colours and action hierarchy

The light-theme primary action uses the established Sure Imports deep indigo `#48439b`, following the owner's rejection of bright blue. Dark-theme primary actions keep the established lavender-purple `#b0a7f5`, with dark text `#19152d`. These values come from the existing shared foundation: no new palette or changes to the other Sure Imports sites were introduced.

Primary actions use a solid brand fill. Secondary actions use a surface background, visible border and brand-coloured text. Ghost and text actions use the same theme accent. Destructive actions retain their semantic red; status badges, provider marks, navigation rows, editor tools, calendar cells and large selectable record cards keep their appropriate roles.

The admin application layer maps older explicit blue/indigo utility buttons onto the canonical primary colour, and older black/gray filled actions onto the secondary treatment. It also covers older button-like links. Shared semantic buttons remain the preferred implementation for new work. This layer is scoped by `data-si-app="admin"`; the shared foundation files are unchanged.

Standard primary and secondary actions use the 46px control height, 10px corners, 14px text and 600 weight. Explicit compact controls keep the smaller foundation size; icon controls keep their specialized touch targets. Financials, Vehicles, Catalogue, Support, WhatsApp reporting and order-adjustment module styles were also aligned so their own CSS does not retain black/white secondary actions.

## Search fields and forms

- The common search field is now 46px tall instead of 64px. Embedded Search actions fit within it; standalone Search actions are 46px tall.
- Search buttons use the brand primary fill instead of `--si-ink`, which previously made them black in light mode and white in dark mode.
- CatalogueSearch now renders AdminSearchInput, retaining its form submission, controlled value, name, 200-character limit, helper text and Clear action. It no longer maintains a second search-field design.
- The remaining custom search fields in Financials, Warranty, Activity Log and Vehicles now use the same primitive. The header and existing shared-search consumers inherit the fixes.
- Search text is consistently 16px and normal weight, including searches placed inside bold labels. This preserves the design contract's iPhone focus-zoom protection.
- Composite fields use the foundation's existing search-field hook, so focus applies to the complete field without an inset rectangle around the input alone. Wrapper focus indication, native events and forwarded refs remain available.
- Legacy Rad text, number, password and textarea components now have consistent label spacing, associated labels, neutral theme surfaces, correctly positioned optional icons and shared control sizing. Fixed 340px mobile widths and inconsistent 60px desktop heights were removed. Textareas retain a taller editing area.
- Header search, theme toggle and profile controls have a consistent gap; the theme control has a 44px target. Vehicle search and visibility fields align, and its search wrapper provides a readable desktop width.
- The catalogue toolbar's obsolete 9px offset was removed after the search-height change.

## Service status bars

A single StatusFilterBar now supplies the presentation for Procurement, Shipping only, Pay supplier, PaySmallSmall, Special sourcing and the legacy Supplier verification counter component. Three duplicated procurement counter files now re-export the canonical procurement component.

Every migrated bar has the same enclosing card, 44px filter controls, 14px sentence-case labels, consistent spacing, tabular count badges and selected/unselected treatment. It scrolls horizontally within its card on narrow screens. Buttons expose their selected state with `aria-pressed`, retain visible keyboard focus, and use `type="button"`. Unavailable counts display an em dash rather than a fabricated zero. Existing clear-filter navigation remains available on Shipping only and Pay supplier.

Service status IDs, navigation destinations, count endpoints and the existing fetch timing are preserved. The shared status component performs no requests itself; this UI work adds no database queries.

Shipping only also now uses a plain “Shipping only” page title, a concise description, a create action beside the heading on desktop and stacked on mobile, matching outer spacing, and a smaller, readable empty state. Decorative uppercase/italic empty-state text and the separate status divider were removed. Order-card headings use clearer labels such as “Created”. Business workflow meanings were not renamed.

## Buttons, typography and containers

The five legacy Rad action wrappers and BackButton now use the existing adminButtons contract. Submit versus non-submit types, click handlers and caller classes are retained. Cancel links and link buttons no longer contain nested interactive buttons. Malformed class concatenation and fixed 203px/49px wrappers were removed; action icons inherit their button colour.

The two legacy form-card wrappers use the standard card surface, border, 16px corners, responsive 16/24px padding, a consistent title/subtitle area and 24px section spacing. Nested main landmarks were removed. Admin section headings share 600 weight; specialized layouts and data-density choices remain page-owned.

A missing order timestamp is now shown as “Time unavailable” instead of being interpreted as January 1970 and producing “20,808 days ago”. No stored timestamps were changed.

## Correct branding

The sidebar now uses the actual approved Sure Imports wordmark instead of an old monochrome icon plus typed text. The two small PNG assets are byte-identical to the main site's approved email wordmarks, with the appropriate light/dark version. The original 440:70 aspect ratio is preserved. Sign-in uses the same assets. Mobile navigation reserves space for its menu toggle, so it cannot cover the wordmark. Navigation toggles also have descriptive accessible labels.

## Verification and scope

- Final admin production build passed: compilation, TypeScript and all 152 static pages. `git diff --check` also passed.
- Shared design hashes and root integration verified; canonical CSS remains byte-identical to the main repository.
- Existing six design-foundation checks passed, covering light/dark text and field contrast, native-select geometry, keyboard focus, reduced motion, forced colours and semantic button integration.
- Existing two search-policy checks passed. Actual search behaviour was separately checked in the browser.
- In Chrome, visually inspected desktop Procurement, Shipping only, its create modal, Financials, Vehicles, Catalogue and Deliveries; inspected mobile Shipping only, Procurement, Vehicles, Warranty, Financials and navigation at approximately 390px width. Both themes were inspected across representative pages.
- Verified a no-match procurement search, Enter submission, Clear restoration and status navigation; no orders were modified. Inspected the corrected mobile wordmark and final desktop vehicle-search width. Restored the original dark theme and closed device emulation/DevTools.
- This is shared-control harmonization with representative visual coverage, not a claim that every record, dialog and permission state in every admin route was opened individually. Sign-in logo replacement and specialized Support/WhatsApp/adjustment styling were checked in source/build, not by executing their operational flows.
- The pre-existing tracked Fez changes were checked against the saved starting diff and remain byte-for-byte unchanged. Existing untracked Fez files were not edited for this task.

## UI files changed

- `app/(auth)/auth/login/components/LoginForm.tsx`
- `app/(dashboard)/dashboard/admin/activity/ActivityWorkspace.tsx`
- `app/(dashboard)/dashboard/buy-phones-laptops/add-devices/components/CounterBoxProcurement.tsx`
- `app/(dashboard)/dashboard/buy-phones-laptops/components/CounterBoxProcurement.tsx`
- `app/(dashboard)/dashboard/buy-phones-laptops/view-category/components/CounterBoxProcurement.tsx`
- `app/(dashboard)/dashboard/catalogs/CatalogManager.module.css`
- `app/(dashboard)/dashboard/components/dashboard-layout.tsx`
- `app/(dashboard)/dashboard/components/sidebar.tsx`
- `app/(dashboard)/dashboard/financials/components/Financials.module.css`
- `app/(dashboard)/dashboard/financials/components/FinancialsTable.tsx`
- `app/(dashboard)/dashboard/pay-small-small/components/CounterBoxPaySmallSmall.tsx`
- `app/(dashboard)/dashboard/pay-supplier/components/CounterBoxPaySupplier.tsx`
- `app/(dashboard)/dashboard/procurement/components/CounterBoxProcurement.tsx`
- `app/(dashboard)/dashboard/procurement/components/OrdersBoxProcurement.tsx`
- `app/(dashboard)/dashboard/shipping-only/components/CounterBoxShippingOnly.tsx`
- `app/(dashboard)/dashboard/shipping-only/components/CreateShippingOnlyRequest.tsx`
- `app/(dashboard)/dashboard/shipping-only/components/OrdersBoxShippingOnly.tsx`
- `app/(dashboard)/dashboard/shipping-only/components/ShippingOnly.tsx`
- `app/(dashboard)/dashboard/shipping-only/page.tsx`
- `app/(dashboard)/dashboard/special-sourcing/components/CounterBoxSpecialSourcing.tsx`
- `app/(dashboard)/dashboard/vehicles/VehicleAdminWorkspace.tsx`
- `app/(dashboard)/dashboard/vehicles/vehicles-admin.css`
- `app/(dashboard)/dashboard/verify-supplier/components/CounterBoxVerifySupplier.tsx`
- `app/(dashboard)/dashboard/whatsapp/report-layout.module.css`
- `app/layout.tsx`
- `app/uix/BackButton.tsx`
- `app/uix/xForm/RadButton.tsx`
- `app/uix/xForm/RadButtonFunction.tsx`
- `app/uix/xForm/RadButtonIcon.tsx`
- `app/uix/xForm/RadButtonSpecial.tsx`
- `app/uix/xForm/RadFormBox.tsx`
- `app/uix/xForm/RadFormLayout.tsx`
- `app/uix/xForm/RadLinkButton.tsx`
- `app/uix/xForm/RadNumber.tsx`
- `app/uix/xForm/RadPassword.tsx`
- `app/uix/xForm/RadText.tsx`
- `app/uix/xForm/RadTextArea.tsx`
- `components/OrderAdjustmentPanel.module.css`
- `components/catalogue/CatalogueSearch.module.css`
- `components/catalogue/CatalogueSearch.tsx`
- `components/search/AdminSearchInput.module.css`
- `components/search/AdminSearchInput.tsx`
- `components/support/support.module.css`
- `components/warranty/WarrantyWorkspace.tsx`
- `lib/getTimeDifference.ts`
- `app/admin-ui.css`
- `components/admin/AdminLogo.tsx`
- `components/admin/StatusFilterBar.tsx`
- `components/admin/StatusFilterBar.module.css`
- `public/brand/sureimports-logo-light.png`
- `public/brand/sureimports-logo-dark.png`

## Subsequent owner refinements

- Corporate Sourcing's NGN and USD fee inputs now use one composite currency control, removing nested input borders. Currency prefixes, labels, field height and the Save action align on desktop and stack on mobile. Existing values and dollar/cents conversion are unchanged. Build, TypeScript and light/dark desktop/mobile inspection passed.
- The owner then requested removal of border highlights in both admin and main website. The shared `app/control-focus.css` layer replaces outer rings with subtle field surfaces and keyboard text emphasis. This supersedes the earlier outline-based focus appearance described above. See `docs/CONTROL_FOCUS.md` for scope and maintenance.
