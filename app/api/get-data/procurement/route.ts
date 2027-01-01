import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
// app/api/upload/route.ts
import { PrismaClient } from '@prisma/client';
import { random } from 'lodash';
import getFileExt from '@/app/utils/fileExt';
import fileFilter from '@/utils/fileFilter';
import randomGenerator from '@/lib/helpers/randomGenerator';
import { NextRequest, NextResponse } from 'next/server';
import { generateSlug } from '@/utils/slugGenerator';


import  {prisma} from '@/lib/prisma'; // Assuming you have Prisma setup

export async function GET(request: NextRequest) {
  const access=await requireAdminServiceAccess('procurement','view');
  if(!access.ok) return access.response;

  const pidUser = request.nextUrl.searchParams.get('pidUser') as any;
  const status = request.nextUrl.searchParams.get('status') as any;

  try {
    const orders = await prisma.orders.findMany({
      where: {
        pidUser: pidUser,
        status: status==='pay-for-shipping'?{in:['pay-for-shipping','warehouse-balance-due']}:status,
      },
      select: {
        id: true,
        pidOrder: true,
        pidUser: true,
        orderName: true,
        destinationCountry: true,
        currencyType: true,
        shippingPlan: true,
        orderCategory: true,
        shippingAddress: true,
        status: true,
        createdAt: true,
      },
      orderBy: [
        { id: 'asc' },
        //{ createdAt: 'asc' },
      ],
    });

    if (!orders) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    return NextResponse.json(orders);
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to fetch user' },
      { status: 500 },
    );
  } finally {
    await prisma.$disconnect();
  }
}
