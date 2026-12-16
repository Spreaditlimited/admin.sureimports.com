import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export type CartonLine = { offerId:string; model:string; ramStorage:string; color:string; quantity:number; unitNgn:number|null; totalNgn:number|null };
export type SupplierLine = { offerId:string; color:string; quantity:number; supplierUsd:string; rateNgnPerUsd:string; allowanceNgn:string; markupNgn:string };
export type CartonRequestRow = { id:string; requestNumber:string; pidUser:string; customerName:string; customerEmail:string; whatsappNumber:string; selections:string|CartonLine[]; supplierSnapshot:string|SupplierLine[]; indicativePhoneTotalNgn:Prisma.Decimal|null; status:string; currentQuoteVersion:number; acceptedQuoteVersion:number|null; invoiceId:string|null; createdAt:Date; updatedAt:Date };
export type CartonQuoteRow = { id:string; requestId:string; version:number; customerLines:string|CartonLine[]; supplierLines:string|SupplierLine[]; phoneTotalNgn:Prisma.Decimal; deliveryNgn:Prisma.Decimal; grandTotalNgn:Prisma.Decimal; rateNgnPerUsd:Prisma.Decimal; allowanceNgn:Prisma.Decimal; markupNgn:Prisma.Decimal; note:string|null; status:string; sentAt:Date|null; acceptedAt:Date|null; createdAt:Date };
export const parseJson = <T,>(value:string|T):T => typeof value === 'string' ? JSON.parse(value) as T : value;
export async function getCartonRequest(id:string){
 const rows=await prisma.$queryRaw<CartonRequestRow[]>`SELECT * FROM wholesale_carton_requests WHERE id=${id} LIMIT 1`;
 return rows[0]||null;
}
export async function getCartonQuotes(id:string){return prisma.$queryRaw<CartonQuoteRow[]>`SELECT * FROM wholesale_carton_quotes WHERE requestId=${id} ORDER BY version DESC`}
export async function getCartonEvents(id:string){return prisma.$queryRaw<Array<{id:string;actorType:string;actorId:string|null;eventType:string;detail:unknown;createdAt:Date}>>`SELECT id,actorType,actorId,eventType,detail,createdAt FROM wholesale_carton_events WHERE requestId=${id} ORDER BY createdAt DESC`}
export async function listCartonRequests(page:number,limit=50){
 const offset=(page-1)*limit;
 const [rows,count]=await Promise.all([
  prisma.$queryRaw<CartonRequestRow[]>`SELECT * FROM wholesale_carton_requests ORDER BY createdAt DESC LIMIT ${limit} OFFSET ${offset}`,
  prisma.$queryRaw<Array<{total:bigint}>>`SELECT COUNT(*) AS total FROM wholesale_carton_requests`,
 ]);
 return {rows,total:Number(count[0]?.total||0)};
}
export function serialiseRequest(row:CartonRequestRow){return {...row,selections:parseJson<CartonLine[]>(row.selections),supplierSnapshot:parseJson<SupplierLine[]>(row.supplierSnapshot),indicativePhoneTotalNgn:row.indicativePhoneTotalNgn==null?null:Number(row.indicativePhoneTotalNgn)}}
export function serialiseQuote(row:CartonQuoteRow){return {...row,customerLines:parseJson<CartonLine[]>(row.customerLines),supplierLines:parseJson<SupplierLine[]>(row.supplierLines),phoneTotalNgn:Number(row.phoneTotalNgn),deliveryNgn:Number(row.deliveryNgn),grandTotalNgn:Number(row.grandTotalNgn),rateNgnPerUsd:Number(row.rateNgnPerUsd),allowanceNgn:Number(row.allowanceNgn),markupNgn:Number(row.markupNgn)}}
