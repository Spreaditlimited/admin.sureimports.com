import { Prisma } from '@prisma/client';
import { WarehouseError } from './policy';
import { trackingKey } from './parcels';
export function warehouseSearchTerm(value: string | null) {
  const term = (value || '').trim();
  if (term.length > 160 || /[\u0000-\u001f]/.test(term))
    throw new WarehouseError(
      'Use a shipment name, reference or supplier tracking number within 160 characters.',
      400,
    );
  return term;
}
function contains(value: string) {
  return '%' + value.replace(/[=%_]/g, '=$&') + '%';
}
/** Applied before LIMIT, retaining the caller's existing owner/service scope. */
export function warehouseSearchFilter(term: string, staff: boolean) {
  if (!term) return Prisma.empty;
  const names = contains(term.toLowerCase()),
    tracking = contains(trackingKey(term));
  return Prisma.sql`AND (LOWER(w.originId) LIKE ${names} ESCAPE '=' OR LOWER(COALESCE(s.shippingName,o.orderName,'')) LIKE ${names} ESCAPE '=' OR LOWER(w.originKind) LIKE ${names} ESCAPE '=' ${staff ? Prisma.sql`OR EXISTS(SELECT 1 FROM JSON_TABLE(IF(JSON_VALID(w.data),w.data,JSON_OBJECT()),'$.supplierParcels[*]' COLUMNS(tracking VARCHAR(160) PATH '$.tracking')) p WHERE REPLACE(REPLACE(UPPER(p.tracking),'-',''),' ','') LIKE ${tracking} ESCAPE '=') OR EXISTS(SELECT 1 FROM JSON_TABLE(IF(JSON_VALID(w.data),w.data,JSON_OBJECT()),'$.receipts[*]' COLUMNS(tracking VARCHAR(160) PATH '$.tracking')) r WHERE REPLACE(REPLACE(UPPER(r.tracking),'-',''),' ','') LIKE ${tracking} ESCAPE '=') OR EXISTS(SELECT 1 FROM JSON_TABLE(IF(JSON_VALID(po.data),po.data,JSON_OBJECT()),'$.shipments[*]' COLUMNS(tracking VARCHAR(160) PATH '$.tracking')) p WHERE REPLACE(REPLACE(UPPER(p.tracking),'-',''),' ','') LIKE ${tracking} ESCAPE '=')` : Prisma.empty})`;
}
export function warehouseTrackingValues(...values: unknown[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    let parsed = value;
    if (typeof value === 'string') {
      try {
        parsed = JSON.parse(value);
      } catch {
        continue;
      }
    }
    if (Array.isArray(parsed))
      for (const item of parsed)
        if (typeof item === 'string' && item.trim()) result.push(item);
  }
  return [...new Set(result)];
}
