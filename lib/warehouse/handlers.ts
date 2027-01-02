import {
  warehouseSearchTerm,
  warehouseSearchFilter,
  warehouseTrackingValues,
} from './search';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { warehouseRun, warehouseBody, type WarehouseResolver } from './http';
import { warehouseStore, initializeWarehouse } from './store';
import { WarehouseError, type WarehouseKind } from './policy';
import { uploadWarehousePhoto, readWarehousePhoto } from './images';
import { readWarehouseFees, saveWarehouseFees } from './settings';
export function warehouseHandlers(
  db: PrismaClient,
  resolve: WarehouseResolver,
) {
  return {
    list(request: Request) {
      return warehouseRun(request, resolve, async (actor) => {
        const url = new URL(request.url),
          kind = url.searchParams.get('originKind') as WarehouseKind | null,
          reference = url.searchParams.get('originId');
        const search = warehouseSearchTerm(url.searchParams.get('q'));
        if (kind && reference) {
          const rows = await db.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM warehouse_workspaces WHERE originKind=${kind} AND originId=${reference}`;
          if (!rows.length) return { record: null };
          return { record: await warehouseStore(db).read(actor, rows[0].id) };
        }
        const rows = await db.$queryRaw<
          Array<{
            id: string;
            originKind: string;
            originId: string;
            revision: number;
            updatedAt: Date;
            title: string | null;
            status: string | null;
            supplierTracking: unknown;
            receivedTracking: unknown;
            procurementTracking: unknown;
          }>
        >`
          SELECT w.id,w.originKind,w.originId,w.revision,w.updatedAt,
          JSON_EXTRACT(w.data,'$.supplierParcels[*].tracking') supplierTracking,
          JSON_EXTRACT(w.data,'$.receipts[*].tracking') receivedTracking,
          JSON_EXTRACT(po.data,'$.shipments[*].tracking') procurementTracking,
          CASE WHEN w.originKind='SHIPPING_ONLY' THEN s.shippingName ELSE o.orderName END title,
          CASE WHEN w.originKind='SHIPPING_ONLY' THEN s.status ELSE o.status END status
          FROM warehouse_workspaces w
          LEFT JOIN shipping_only s ON w.originKind='SHIPPING_ONLY' AND s.pidShippingOnly=w.originId AND s.pidUser=w.pidUser
          LEFT JOIN orders o ON w.originKind='PROCUREMENT' AND o.pidOrder=w.originId AND o.pidUser=w.pidUser
          LEFT JOIN procurement_operations po ON w.originKind='PROCUREMENT' AND po.pidOrder=w.originId
          WHERE ${actor.kind === 'CUSTOMER' ? Prisma.sql`w.pidUser=${actor.id}` : Prisma.sql`((${actor.scopes?.includes('PROCUREMENT') ?? true} AND w.originKind='PROCUREMENT') OR (${actor.scopes?.includes('SHIPPING_ONLY') ?? true} AND w.originKind='SHIPPING_ONLY'))`}
          AND ((w.originKind='SHIPPING_ONLY' AND s.pidShippingOnly IS NOT NULL AND COALESCE(s.status,'')<>'request-cancelled')
            OR (w.originKind='PROCUREMENT' AND o.pidOrder IS NOT NULL))
          ${warehouseSearchFilter(search, actor.kind !== 'CUSTOMER')}
          ORDER BY w.updatedAt DESC LIMIT 100`;
        return {
          records: rows.map(
            ({
              supplierTracking,
              receivedTracking,
              procurementTracking,
              ...r
            }) => ({
              ...r,
              revision: Number(r.revision),
              ...(actor.kind !== 'CUSTOMER'
                ? {
                    supplierTracking: warehouseTrackingValues(
                      supplierTracking,
                      receivedTracking,
                      procurementTracking,
                    ),
                  }
                : {}),
            }),
          ),
          role: actor.kind,
          superadmin: !!actor.superadmin,
          canEdit: actor.canEdit !== false,
        };
      });
    },
    initialize(request: Request) {
      return warehouseRun(request, resolve, async (actor) => {
        const body = await warehouseBody(request);
        return {
          record: await initializeWarehouse(
            db,
            actor,
            body.originKind as WarehouseKind,
            String(body.originId || ''),
          ),
        };
      });
    },
    read(request: Request, id: string) {
      return warehouseRun(request, resolve, async (actor) => ({
        ...(await warehouseStore(db).read(actor, id)),
        role: actor.kind,
        superadmin: !!actor.superadmin,
        canEdit: actor.canEdit !== false,
      }));
    },
    mutate(request: Request, id: string) {
      return warehouseRun(request, resolve, async (actor) =>
        warehouseStore(db).mutate(actor, id, await warehouseBody(request)),
      );
    },
    upload(request: Request, id: string, receiptId: string) {
      return warehouseRun(request, resolve, (actor) =>
        uploadWarehousePhoto(db, actor, id, receiptId, request),
      );
    },
    image(request: Request, id: string, photoId: string) {
      return warehouseRun(request, resolve, (actor) =>
        readWarehousePhoto(db, actor, id, photoId),
      );
    },
    fees(request: Request) {
      return warehouseRun(request, resolve, async (actor) => {
        if (actor.kind === 'CUSTOMER')
          throw new WarehouseError('Admin access required.', 403);
        return request.method === 'GET'
          ? readWarehouseFees(db)
          : saveWarehouseFees(
              db,
              actor,
              (await warehouseBody(request)) as never,
            );
      });
    },
    catalogue(request: Request) {
      return warehouseRun(request, resolve, async (actor) => {
        if (actor.kind === 'CUSTOMER')
          throw new WarehouseError('Admin access required.', 403);
        return db.$queryRaw<
          Array<{
            id: string;
            countryId: string;
            name: string;
            country: string;
            unit: string;
            rate: string;
            currency: string;
          }>
        >`SELECT p.pidShippingPlan id,p.countryId countryId,p.shippingPlanName name,c.countryName country,CASE WHEN c.countryName='Nigeria' AND p.shippingPlanName='SEA_SHIPPING' THEN 'CBM' ELSE COALESCE(p.shippingPlanUnit,'KG') END unit,CAST(CASE WHEN c.countryName='Nigeria' AND p.shippingPlanName='SEA_SHIPPING' THEN e.quotationSeaRateNgnPerCbm ELSE p.shippingPlanRate END AS CHAR) rate,CASE WHEN c.countryName='Nigeria' AND p.shippingPlanName='SEA_SHIPPING' THEN 'NGN' ELSE 'USD' END currency FROM shippingplan p JOIN country c ON c.pidCountry=p.countryId CROSS JOIN exchange_rate e WHERE e.id=1 AND p.shippingPlanRate>0 AND COALESCE(p.status,'') NOT IN ('inactive','disabled','deleted','archived','draft','0') AND COALESCE(c.status,'') NOT IN ('inactive','disabled','deleted','archived','draft','0') ORDER BY (c.countryName='Nigeria') DESC,c.countryName,p.shippingPlanName`;
      });
    },
  };
}
