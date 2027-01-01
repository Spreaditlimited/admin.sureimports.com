import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session-cookie';
import { beginActivity, finishActivity } from '@/lib/activity/store';
import { guardPublicForm } from "@/lib/security/publicFormGuard";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { generateToken } from "@/lib/jwt";

export async function POST(request: Request) {
  const securityFailure = await guardPublicForm(request, {
    scope: "admin-login",
    action: "login",
    ipMax: 30,
    identityMax: 10,
  });
  if (securityFailure) return securityFailure;

  try {
    const { userEmail, userPassword, captchaToken } = await request.json();

    if (
      typeof userEmail !== "string" ||
      typeof userPassword !== "string" ||
      !userPassword ||
      userPassword.length > 128
    ) {
      return NextResponse.json(
        { message: "Email and password are required." },
        { status: 400 },
      );
    }

    const user = await prisma.admin.findUnique({ where: { userEmail } });
    if (!user || typeof user.userPassword !== "string" || !user.userPassword) {
      return NextResponse.json(
        { message: "Invalid credentials" },
        { status: 401 },
      );
    }

    const isPasswordValid = await bcrypt.compare(
      userPassword,
      user.userPassword,
    );
    if (!isPasswordValid) {
      return NextResponse.json(
        { message: "Invalid credentials" },
        { status: 401 },
      );
    }

    const activityId = await beginActivity(user, '/api/auth/login', 'POST', {}, user.pidUser);
    const token = generateToken({
      pidUser: user.pidUser,
      sessionVersion: user.userSession || null,
      userEmail: user.userEmail,
      userFirstname: user.userFirstname,
    });

    const response = NextResponse.json({ message: "Login successful" });
    response.cookies.set(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      sameSite: "strict",
    });

    await finishActivity(activityId, 'SUCCEEDED', 200);
    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 },
    );
  }
}
