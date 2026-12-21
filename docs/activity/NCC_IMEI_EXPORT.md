# NCC IMEI upload export

Local workspace: /dashboard/store/ncc-export, under Store Management and linked from Store Orders.

The original blank devices-template.xlsx from Downloads is stored as base64 plus its SHA-256 in config/ncc-device-template.json. The production application uses fflate to retain the source archive’s workbook, sheet name, headers, formatting and relationships. Only worksheet data and dimension change. This is an application export, not an independently redesigned spreadsheet.

One physical phone per row. IMEI 1 and IMEI 2 come from saved identifiers and are written as inline text, including leading zeroes. IMEI 3 is preserved as a blank column because current device records support one or two slots. Model defaults to the order’s product-name snapshot; unambiguous storage tokens supply GB hints, with TB converted to GB. 5G is excluded. Staff review all fields.

Owner instruction: Cost Price uses our naira price. Default is the order’s unit_price, not quantity total, supplier RMB cost or today’s catalogue price. NGN is fixed in the UI/API; the template has no separate currency column. Conditions default from the catalogue: BRAND_NEW → Brand new, PRE_OWNED/REFURBISHED → Pre-owned, OPEN_BOX → Open box. Unknown fields remain blank. The NCC template contains no dropdown, examples or accepted condition-value list. Conditions remain editable; successful portal validation has not been established. Edits affect the download only.

Store view permission required for listing; Store edit permission for export. Same-origin POST, bounded 512KB body, up to 500 selected devices, parameterized queries, one bounded list query per page and one set query per export. No count query or per-device queries. Revalidates saved device IDs and revisions, all IMEI slots, Luhn checks, global in-file uniqueness and required review fields. Incomplete/stale selections are rejected. All text is XML escaped and exported as literal strings, never formulas.

Export calls unified activity recording with actor, count, order references, NGN and workbook hash. No raw IMEI list or full workbook is stored in that general log. Existing dedicated device history remains. Export does not write payments, shop prices, IMEIs, fulfilment status or NCC registration status; it does not call NCC. A download or repeat download is not proof of portal registration. Staff must retain the portal acknowledgement separately. No new DB migration is needed for export; the pending unified activity migration is required.

Checks: ncc-export.test.cjs, existing activity coverage tests, TypeScript, admin production build, design foundation check, desktop and 390×844 mobile visual review. Actual local download checked independently for ZIP integrity, well-formed XML, IMEI text types and exact field values against a clearly labelled existing QA preview phone. No production data changed or NCC upload performed.
