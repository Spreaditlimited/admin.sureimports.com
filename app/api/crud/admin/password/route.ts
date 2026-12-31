import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { isSuperAdminStatus } from "@/lib/accessControl";
import {
  generateAdminPassword,
  adminPasswordError,
} from "@/lib/admin-password";
import { validPublicFormOrigin } from "@/lib/security/publicFormOrigin";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
const reply = (body: object, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", Pragma: "no-cache" },
  });
async function activityPOST(request: Request) {
  const access = await requireAdminServiceAccess("admin_mgt", "edit");
  if (!access.ok) return access.response;
  if (!isSuperAdminStatus(access.admin.userStatus))
    return reply(
      { message: "Only a super admin can generate or reset admin passwords." },
      403,
    );
  if (!request.headers.get("origin") || !validPublicFormOrigin(request))
    return reply({ message: "Invalid request origin." }, 403);
  if (Number(request.headers.get("content-length")) > 4096)
    return reply({ message: "Request is too large." }, 413);
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4096)
      return reply({ message: "Request is too large." }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
  } catch {
    return reply({ message: "Invalid request." }, 400);
  }
  if (body.action === "generate")
    return reply({ password: generateAdminPassword() });
  if (
    body.action !== "reset" ||
    typeof body.pidUser !== "string" ||
    body.pidUser.length > 191
  )
    return reply({ message: "Choose an admin to reset." }, 400);
  const invalid = adminPasswordError(body.password);
  if (invalid) return reply({ message: invalid }, 400);
  if (body.pidUser === access.admin.pidUser)
    return reply(
      { message: "Change your own password from Profile instead." },
      400,
    );
  const hash = await bcrypt.hash(body.password as string, 12);
  const changed = await prisma.$transaction(async (tx) => {
    const target = await tx.admin.findUnique({
      where: { pidUser: body.pidUser as string },
      select: { pidUser: true },
    });
    if (!target) return false;
    await tx.admin.update({
      where: { pidUser: target.pidUser },
      data: {
        userPassword: hash,
        userSession: "ADMIN_SESSION_" + randomUUID(),
        updatedAt: new Date(),
      },
    });
    return true;
  });
  if (!changed) return reply({ message: "Admin account was not found." }, 404);
  describeActivity({
    action: "reset_admin_access",
    targetId: body.pidUser,
    sessionsRevoked: true,
  });
  return reply({
    statusx: "SUCCESS",
    message: "Password reset. Previous sign-in sessions have ended.",
  });
}
export const POST = withAdminActivity("/api/crud/admin/password", activityPOST);
