import { withAdminActivity } from '@/lib/activity/route';
import { NextRequest, NextResponse } from 'next/server';
import { createPrismaClient } from '@/lib/prisma';

const prisma = createPrismaClient();

 async function activityPATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { pidProduct, productVisibility } = body;

    if (!pidProduct) {
      return NextResponse.json(
        {
          statusx: 'ERROR',
          message: 'Product ID is required',
        },
        { status: 400 }
      );
    }

    const updatedProduct = await prisma.store.update({
      where: { pidProduct },
      data: {
        productVisibility,
        updatedAt: new Date(),
      },
    });

    return NextResponse.json({
      statusx: 'SUCCESS',
      message: `Product ${productVisibility ? 'shown' : 'hidden'} successfully`,
      data: updatedProduct,
    });
  } catch (error: any) {
    console.error('Error toggling visibility:', error);
    return NextResponse.json(
      {
        statusx: 'ERROR',
        message: 'Failed to update product visibility',
        error: error.message,
      },
      { status: 500 }
    );
  } finally {
    await prisma.$disconnect();
  }
}

export const PATCH = withAdminActivity('/api/crud/store/toggle-visibility', activityPATCH);
