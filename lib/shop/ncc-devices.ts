import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { storageFromModel, nairaUnitPrice, conditionLabel, type NccDevice } from './ncc-export';
const eligible=Prisma.sql`(LOWER(p.productCategory) IN ('phone','phones','smartphone','smartphones') OR ((p.productCategory IS NULL OR p.productCategory='') AND s.product_name REGEXP 'iphone|pixel|galaxy|samsung|smartphone')) AND UPPER(s.status) NOT IN ('CANCELLED','CANCELED','REFUNDED')`;
export async function nccDevices(options:{ids?:string[];q?:string;after?:string}){
 const q=options.q||'';const like='%'+q.replace(/[!%_]/g,'!$&')+'%';
 const rows=await prisma.$queryRaw<Array<Omit<NccDevice,'storage'|'cost'|'condition'>&{unitPrice:string;productCondition:string|null}>>(Prisma.sql`
 SELECT d.id,d.saleId,COALESCE(NULLIF(s.ext1,''),s.pidStore) orderId,d.unitIndex,d.revision,d.imeiCount,s.product_name model,s.unit_price unitPrice,p.productCondition,
 MAX(CASE WHEN i.slot=1 THEN i.imei END) imei1,MAX(CASE WHEN i.slot=2 THEN i.imei END) imei2
 FROM shop_phone_devices d JOIN store_sales s ON s.pidStore=d.saleId LEFT JOIN store p ON p.pidProduct=s.pidProduct
 LEFT JOIN shop_phone_imeis i ON i.deviceId=d.id
 WHERE ${eligible} AND d.unitIndex>=1 AND d.unitIndex<=CAST(s.quantity AS UNSIGNED)
 ${options.ids?Prisma.sql`AND d.id IN (${Prisma.join(options.ids)})`:Prisma.sql`AND d.id>${options.after||''} AND (${q}='' OR s.ext1 LIKE ${like} ESCAPE '!' OR s.pidStore LIKE ${like} ESCAPE '!' OR s.product_name LIKE ${like} ESCAPE '!')`}
 GROUP BY d.id,d.saleId,s.ext1,s.pidStore,d.unitIndex,d.revision,d.imeiCount,s.product_name,s.unit_price,p.productCondition
 ORDER BY d.id LIMIT ${options.ids?500:51}`);
 return rows.map(({unitPrice,productCondition,...row})=>({...row,storage:storageFromModel(row.model),cost:nairaUnitPrice(unitPrice),condition:conditionLabel(productCondition)}));
}
