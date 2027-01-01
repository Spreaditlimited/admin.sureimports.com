import type { Prisma } from '@prisma/client';
import type { WarehouseKind } from './policy';
import { warehousePermissionDecision } from './access-policy';
export async function warehouseStaffRecipients(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  kind: WarehouseKind,
) {
  const rows = await db.$queryRaw<
    Array<{
      id: string;
      status: string;
      serviceKey: string | null;
      canView: number;
      canEdit: number;
    }>
  >`SELECT a.pidUser id,a.userStatus status,p.serviceKey,p.canView,p.canEdit FROM admin a LEFT JOIN admin_permissions p ON p.pidUser=a.pidUser WHERE a.userStatus IN ('L1','superadmin','L2','L3','admin')`;
  const ids = [...new Set(rows.map((r) => r.id))];
  return ids.filter((id) => {
    const selected = rows.filter((r) => r.id === id),
      decision = warehousePermissionDecision(id, selected[0].status, selected);
    return decision?.scopes?.includes(kind);
  });
}
