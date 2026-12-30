import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
export async function queueOperationsNotice(
  tx: Tx,
  pidOrder: string,
  kind: string,
  key: string,
  targets: string[],
  buyerId: string | null,
) {
  const recipients = await tx.$queryRaw<
    Array<{
      pidUser: string;
      userStatus: string | null;
      serviceKey: string | null;
    }>
  >`SELECT a.pidUser,a.userStatus,p.serviceKey FROM admin a LEFT JOIN admin_permissions p ON p.pidUser=a.pidUser AND p.canView=1 WHERE COALESCE(a.userStatus,'') IN ('L1','superadmin','L2','L3','admin')`;
  const ids = new Set(
    recipients
      .filter(
        (r) =>
          (targets.includes("super") &&
            ["L1", "superadmin"].includes(r.userStatus || "")) ||
          targets.includes(r.serviceKey || "") ||
          (targets.includes("buyer") &&
            r.pidUser === buyerId &&
            r.serviceKey === "procurement_buying"),
      )
      .map((r) => r.pidUser),
  );
  for (const recipient of ids) {
    const id = createHash("sha256")
      .update(`${pidOrder}:${kind}:${key}:${recipient}`)
      .digest("hex");
    await tx.$executeRaw`INSERT IGNORE INTO procurement_operations_emails (id,pidOrder,recipientId,kind) VALUES (${id},${pidOrder},${recipient},${kind})`;
  }
}
