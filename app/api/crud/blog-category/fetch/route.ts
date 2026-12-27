import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const categories = await prisma.blog_category.findMany({
      where: {
        status: 'active',
      },
      orderBy: [
        { categoryOrder: 'asc' },
        { categoryName: 'asc' },
      ],
      include: {
        _count: {
          select: { blogs: true },
        },
      },
    });

    return NextResponse.json({
      success: true,
      data: categories,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    console.error('Error fetching categories:', error);
    return NextResponse.json(
      {
        success: false,
        message: 'Failed to fetch categories',
      },
      { status: 500 }
    );
  }
}
