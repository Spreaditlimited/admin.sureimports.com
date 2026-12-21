import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { safeActivityDetails, activityModule, activityLabel } from "./policy";
export type ActivityActor = {
  pidUser: string;
  userFirstname?: string | null;
  userLastname?: string | null;
  userEmail: string;
};
export async function beginActivity(
  actor: ActivityActor,
  route: string,
  method: string,
  details: Record<string, unknown>,
  targetId: string | null,
) {
  const id = `ACT_${randomUUID()}`;
  const name =
    `${actor.userFirstname || ""} ${actor.userLastname || ""}`.trim() ||
    actor.userEmail;
  await prisma.$executeRaw`INSERT INTO admin_activity_requests(id,actorId,actorName,actorEmail,module,action,route,method,targetId,details) VALUES(${id},${actor.pidUser},${name},${actor.userEmail},${activityModule(route)},${activityLabel(route, method)},${route},${method},${targetId},${JSON.stringify(safeActivityDetails(details))})`;
  return id;
}
export async function finishActivity(
  id: string,
  outcome: string,
  status: number | null,
  details: unknown = {},
) {
  await prisma.$executeRaw`INSERT INTO admin_activity_results(requestId,outcome,httpStatus,details) VALUES(${id},${outcome},${status},${JSON.stringify(safeActivityDetails(details))})`;
}
