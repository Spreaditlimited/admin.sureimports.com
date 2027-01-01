import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  WarehouseError,
  decimalUnits,
  type FeeSettings,
  type WarehouseActor,
} from './policy';
export async function readWarehouseFees(
  db: Pick<PrismaClient, '$queryRaw'>,
): Promise<FeeSettings> {
  const [row] = await db.$queryRaw<
    FeeSettings[]
  >`SELECT revision,CAST(consolidationRmb AS CHAR) consolidationRmb,CAST(checkingRmb AS CHAR) checkingRmb FROM warehouse_fee_settings WHERE id=1`;
  if (!row)
    throw new WarehouseError('Warehouse settings are not installed.', 503);
  return { ...row, revision: Number(row.revision) };
}
export async function saveWarehouseFees(
  db: PrismaClient,
  actor: WarehouseActor,
  input: FeeSettings,
) {
  if (!actor.superadmin)
    throw new WarehouseError(
      'Only a Super Admin can change warehouse fees.',
      403,
    );
  for (const key of ['consolidationRmb', 'checkingRmb'] as const)
    if (input[key] !== null) decimalUnits(input[key], 4);
  return db.$transaction(async (tx) => {
    const [old] = await tx.$queryRaw<
      FeeSettings[]
    >`SELECT revision,CAST(consolidationRmb AS CHAR) consolidationRmb,CAST(checkingRmb AS CHAR) checkingRmb FROM warehouse_fee_settings WHERE id=1 FOR UPDATE`;
    if (!old || Number(old.revision) !== input.revision)
      throw new WarehouseError('Settings changed. Refresh and try again.');
    const after: FeeSettings = {
      revision: input.revision,
      consolidationRmb: input.consolidationRmb,
      checkingRmb: input.checkingRmb,
    };
    await tx.$executeRaw`UPDATE warehouse_fee_settings SET consolidationRmb=${after.consolidationRmb},checkingRmb=${after.checkingRmb},revision=revision+1,updatedBy=${actor.id},updatedAt=NOW(3) WHERE id=1`;
    // Dedicated event, retained independently of operational order records.
    await tx.$executeRaw`INSERT INTO warehouse_events(id,workspaceId,revision,actorId,actorKind,action,summary,payload,customerVisible) VALUES(${randomUUID()},'SETTINGS',${Number(old.revision) + 1},${actor.id},'REVIEWER','fee_settings','RMB warehouse fee settings changed.',${JSON.stringify({ before: { ...old, revision: Number(old.revision) }, after })},0)`;
    return { revision: Number(old.revision) + 1 };
  });
}
