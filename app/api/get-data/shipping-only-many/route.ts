import { getShippingPresentation } from '@/lib/shippingPresentationServer';

import { NextRequest, NextResponse } from 'next/server';
import  {prisma} from '@/lib/prisma'; // Assuming you have Prisma setup
import { getShippingOnlyStatusVariantsForFilter } from '@/lib/shippingOnlyStatus';
import { encodeShippingOnlyLinkedRequestId } from '@/lib/invoiceLinkedService';

export async function GET(request: NextRequest) {

  const status = request.nextUrl.searchParams.get('status') as any;
  const statusVariants = getShippingOnlyStatusVariantsForFilter(status);

  const orderALL = await prisma.shipping_only.findMany({
    where: statusVariants.length > 0 ? { status: { in: statusVariants } } : { status: status }, // Filter by selected stage with legacy aliases
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      pidShippingOnly: true,
      pidUser: true,
      whatsappNumber: true,
      shippingName: true,
      shippingTo: true,
      grossWeight: true,
      trackingNumber: true,
      shippingPlan: true,
      expectedShipments: true,
      wantProductVerification: true,
      wantConsolidation: true,
      multipleSuppliers: true,
      description: true,
      status: true,
      createdAt: true,
    },
  });

  const linkedRequestIds = orderALL.map(row => encodeShippingOnlyLinkedRequestId(row.pidShippingOnly));
  const [presentation, linkedInvoices] = await Promise.all([
    getShippingPresentation(),
    prisma.invoices.findMany({
      where: { linkedRequestId: { in: linkedRequestIds } },
      select: { pidInvoice: true, invoiceNumber: true, linkedRequestId: true, status: true, balanceDue: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const invoiceMap = new Map<string, (typeof linkedInvoices)[number]>();
  linkedInvoices.forEach((invoice) => {
    if (invoice.linkedRequestId && !invoiceMap.has(invoice.linkedRequestId)) {
      invoiceMap.set(invoice.linkedRequestId, invoice);
    }
  });

  const result = orderALL.map((row) => ({
    ...row,
    shippingToName: presentation.country(row.shippingTo),
    shippingPlanName: presentation.method(row.shippingPlan),
    shippingTimeline: presentation.timeline(row.shippingTo, row.shippingPlan),
    invoice: invoiceMap.get(encodeShippingOnlyLinkedRequestId(row.pidShippingOnly)) || null,
  }));

  return NextResponse.json(result);
}
