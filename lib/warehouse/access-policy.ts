import type { WarehouseActor, WarehouseKind } from './policy';
export type WarehouseGrant = {
  serviceKey: string | null;
  canView: boolean | number | null;
  canEdit: boolean | number | null;
};
export function warehousePermissionDecision(
  id: string,
  status: string | null,
  grants: WarehouseGrant[],
  edit = false,
): WarehouseActor | null {
  const superadmin = ['L1', 'superadmin'].includes(status || '');
  if (superadmin)
    return {
      id,
      kind: 'REVIEWER',
      superadmin: true,
      canEdit: true,
      scopes: ['PROCUREMENT', 'SHIPPING_ONLY'],
    };
  const view = (key: string) =>
      grants.some((g) => g.serviceKey === key && g.canView),
    allowed = (key: string) =>
      grants.some(
        (g) => g.serviceKey === key && g.canView && (!edit || g.canEdit),
      );
  if (
    !['L2', 'L3', 'admin'].includes(status || '') ||
    !allowed('warehouse') ||
    view('procurement_buying')
  )
    return null;
  const reviewer =
    !view('procurement_warehouse') &&
    (view('procurement') || view('shipping_only'));
  const scopes: WarehouseKind[] = reviewer
    ? [
        ...(allowed('procurement') ? ['PROCUREMENT' as const] : []),
        ...(allowed('shipping_only') ? ['SHIPPING_ONLY' as const] : []),
      ]
    : ['PROCUREMENT', 'SHIPPING_ONLY'];
  if (!scopes.length) return null;
  return {
    id,
    kind: reviewer ? 'REVIEWER' : 'WAREHOUSE',
    superadmin: false,
    canEdit:
      !!grants.some(
        (g) => g.serviceKey === 'warehouse' && g.canView && g.canEdit,
      ) &&
      (!reviewer ||
        grants.some(
          (g) =>
            ['procurement', 'shipping_only'].includes(g.serviceKey || '') &&
            g.canView &&
            g.canEdit,
        )),
    scopes,
  };
}
