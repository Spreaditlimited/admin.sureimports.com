import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
export async function GET(request: NextRequest) {
  const access = await requireAdminServiceAccess("invoicing", "edit");
  if (!access.ok) return access.response;
  const q = String(request.nextUrl.searchParams.get("q") || "")
    .trim()
    .slice(0, 120);
  const headers = { "Cache-Control": "private, no-store" };
  if (q.length < 2) return NextResponse.json({ products: [] }, { headers });
  try {
    const products = await prisma.store.findMany({
      where: {
        productVisibility: true,
        AND: [
          {
            OR: [
              { productStatus: null },
              { productStatus: "" },
              { productStatus: "available" },
            ],
          },
          ...q
            .split(/\s+/)
            .slice(0, 8)
            .map((word) => ({
              OR: [
                { productName: { contains: word } },
                { productBrand: { contains: word } },
              ],
            })),
        ],
      },
      select: {
        pidProduct: true,
        productName: true,
        productCategory: true,
        productBrand: true,
        productImage: true,
        productPrice: true,
        productCondition: true,
        productMOQ: true,
      },
      orderBy: [{ productName: "asc" }, { pidProduct: "asc" }],
      take: 12,
    });
    return NextResponse.json(
      {
        products: products
          .filter(
            (p) =>
              Number.isFinite(p.productPrice) && Number(p.productPrice) > 0,
          )
          .map((p) => ({
            ...p,
            productName:
              p.productName?.replace(/\brefurbished\b/gi, "Pre-owned") ||
              p.productName,
            productCondition:
              p.productCondition === "REFURBISHED"
                ? "Pre-owned"
                : p.productCondition === "BRAND_NEW"
                  ? "Brand new"
                  : p.productCondition === "PRE_OWNED"
                    ? "Pre-owned"
                    : p.productCondition,
            minimumQuantity: Math.max(1, Math.ceil(p.productMOQ || 1)),
          })),
      },
      { headers },
    );
  } catch {
    return NextResponse.json(
      { message: "Products could not be loaded. Try again." },
      { status: 503, headers },
    );
  }
}
