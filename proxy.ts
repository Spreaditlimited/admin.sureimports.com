import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/jwt";
import { buyerRequestAllowed } from "@/lib/procurement/buyer-policy";

const boundaryPath = "/api/auth/access-boundary";
export async function proxy(request: NextRequest) {
  // This endpoint authenticates its own caller and returns only a restriction
  // decision. Excluding it here prevents recursive proxy requests.
  if (request.nextUrl.pathname === boundaryPath) return NextResponse.next();
  const token = request.cookies.get("token")?.value;
  if (!token) return NextResponse.next();
  const payload = verifyToken(token) as { pidUser?: string } | null;
  if (!payload?.pidUser) return NextResponse.next();
  try {
    const origin = process.env.NODE_ENV !== "production"
      ? request.nextUrl.origin
      : process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "https://admin.sureimports.com";
    const headers: Record<string, string> = { cookie: `token=${token}` };
    if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET)
      headers["x-vercel-protection-bypass"] =
        process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    const response = await fetch(new URL(boundaryPath, origin), {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!response.ok)
      throw new Error(`Boundary check returned ${response.status}`);
    const decision = await response.json();
    if (typeof decision.restricted !== "boolean")
      throw new Error("Invalid boundary decision");
    if (
      decision.restricted &&
      !buyerRequestAllowed(request.nextUrl.pathname, request.method)
    ) {
      if (request.nextUrl.pathname.startsWith("/dashboard"))
        return NextResponse.redirect(
          new URL("/dashboard/procurement", request.url),
        );
      return NextResponse.json(
        { message: "Your role can access procurement operations only." },
        { status: 403 },
      );
    }
    return NextResponse.next();
  } catch {
    console.error("Admin role boundary verification unavailable");
    return NextResponse.json(
      { message: "Access could not be checked. Please retry." },
      { status: 503 },
    );
  }
}
export const config = { matcher: ["/api/:path*", "/dashboard/:path*"] };
