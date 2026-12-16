import { NextResponse } from 'next/server';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { getCartonQuotes, getCartonRequest, parseJson, type CartonLine, type SupplierLine } from '@/lib/wholesaleCartonRequests';

export const runtime='nodejs';
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 const {id}=await context.params;const row=await getCartonRequest(id);
 if(!row)return NextResponse.json({message:'Request not found.'},{status:404});
 const quotes=await getCartonQuotes(id);
 const latest=quotes.find(quote=>quote.status!=='VOID');
 const lines=parseJson<CartonLine[]>(row.selections);
 const supplier=latest?parseJson<SupplierLine[]>(latest.supplierLines):parseJson<SupplierLine[]>(row.supplierSnapshot);
 const pdf=new jsPDF({unit:'mm',format:'a4'});
 pdf.setFont('helvetica','bold');pdf.setFontSize(17);pdf.text('Sure Imports | Supplier carton review',14,20);
 pdf.setFont('helvetica','normal');pdf.setFontSize(10);pdf.text(`Request ${row.requestNumber}  |  ${new Date(row.createdAt).toLocaleDateString('en-GB')}`,14,28);
 pdf.text('Internal supplier discussion copy. Do not send to customer.',14,35);
 autoTable(pdf,{startY:43,head:[['Model / memory','Colour','Qty','Supplier USD / unit','Supplier USD / line']],
  body:lines.map((line,index)=>[`${line.model} ${line.ramStorage}`,line.color||'Any available',String(line.quantity),
   `$${Number(supplier[index]?.supplierUsd||0).toFixed(2)}`,
   `$${(Number(supplier[index]?.supplierUsd||0)*line.quantity).toFixed(2)}`]),
  styles:{fontSize:9,cellPadding:3},headStyles:{fillColor:[72,67,155]}});
 const total=lines.reduce((sum,line,index)=>sum+Number(supplier[index]?.supplierUsd||0)*line.quantity,0);
 const end=(pdf as jsPDF & {lastAutoTable?:{finalY:number}}).lastAutoTable?.finalY||100;
 pdf.setFont('helvetica','bold');pdf.text(`20 phones  |  Supplier total: $${total.toFixed(2)}`,14,end+10);
 pdf.setFont('helvetica','normal');pdf.text('Confirm exact variants, colours, availability and dispatch timing with the supplier.',14,end+18);
 const data=pdf.output('arraybuffer');
 return new NextResponse(new Uint8Array(data),{headers:{'content-type':'application/pdf','content-disposition':`attachment; filename="${row.requestNumber}-supplier-review.pdf"`,'cache-control':'private, no-store'}});
}
