import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session-cookie';
import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/jwt";
import { buyerRequestAllowed } from "@/lib/procurement/buyer-policy";

const boundaryPath = "/api/auth/access-boundary";
export async function proxy(request: NextRequest) {
  // This endpoint authenticates its own caller and returns only a restriction
  // decision. Excluding it here prevents recursive proxy requests.
  if (
    request.nextUrl.pathname === boundaryPath ||
    request.nextUrl.pathname === "/api/auth/login"
  ) return NextResponse.next();
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  if (!token) return NextResponse.next();
  const payload = verifyToken(token) as { pidUser?: string } | null;
  if (!payload?.pidUser) return NextResponse.next();
  try {
    const origin = process.env.NODE_ENV !== "production"
      ? request.nextUrl.origin
      : process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "https://admin.sureimports.com";
    const headers: Record<string, string> = { cookie: `${ADMIN_SESSION_COOKIE}=${token}` };
    if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET)
      headers["x-vercel-protection-bypass"] =
        process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    const response = await fetch(new URL(boundaryPath, origin), {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (response.status === 401) {
      const expired = request.nextUrl.pathname.startsWith("/dashboard")
        ? NextResponse.redirect(new URL("/auth/login", request.url))
        : NextResponse.json({ message: "Please sign in again." }, { status: 401 });
      expired.cookies.set(ADMIN_SESSION_COOKIE, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        expires: new Date(0),
      });
      return expired;
    }
    if (!response.ok)
      throw new Error(`Boundary check returned ${response.status}`);
    const decision = await response.json();
    if (typeof decision.restricted !== "boolean")
      throw new Error("Invalid boundary decision");
    if (
      decision.restricted &&
      !buyerRequestAllowed(request.nextUrl.pathname, request.method) &&
      !(decision.warehouse === true && ((request.nextUrl.pathname === "/dashboard/warehouse" && request.method === "GET") || (/^\/api\/warehouse(?:\/|$)/.test(request.nextUrl.pathname) && ["GET","POST"].includes(request.method))))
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
