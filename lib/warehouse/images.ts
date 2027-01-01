import { randomUUID, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { getCloudinary } from '@/lib/cloudinary/config';
import { inspectAttachment } from '@/lib/support/attachment-policy';
import {
  WarehouseError,
  assertReceiptEditable,
  resetReceiptReview,
  type WarehouseActor,
} from './policy';
import { warehouseAccess, warehouseEvent } from './store';
export async function uploadWarehousePhoto(
  db: PrismaClient,
  actor: WarehouseActor,
  id: string,
  receiptId: string,
  request: Request,
) {
  if (actor.kind === 'CUSTOMER' || actor.canEdit === false)
    throw new WarehouseError(
      'Warehouse image upload is not assigned to your role.',
      403,
    );
  const initial = await warehouseAccess(db, actor, id),
    receipt = initial.document.receipts.find((r) => r.id === receiptId);
  if (!receipt) throw new WarehouseError('Receipt unavailable.', 404);
  if (
    [
      'completed',
      'product-delivered',
      'handed-to-shipper',
      'cancelled',
      'request-cancelled',
      'cancelled-request',
    ].includes(initial.originStatus || '')
  )
    throw new WarehouseError(
      'This shipment is closed. Its inspection photos are read-only.',
    );
  assertReceiptEditable(initial.document, receiptId);
  if (Number(request.headers.get('x-revision')) !== initial.revision)
    throw new WarehouseError('The receipt changed. Refresh before uploading.');
  const reader = request.body?.getReader();
  if (!reader) throw new WarehouseError('Choose an image.', 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > 3 * 1024 * 1024) {
        await reader.cancel();
        throw new WarehouseError('Choose an image up to 3 MB.', 413);
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks);
  let inspected;
  try {
    inspected = inspectAttachment(bytes, 'Inspection photo');
  } catch {
    throw new WarehouseError('Choose a valid JPG, PNG or WebP image.', 415);
  }
  if (!/\.(jpg|png|webp)$/.test(inspected.name))
    throw new WarehouseError(
      'Only images are supported. Videos and documents are not accepted.',
      415,
    );
  const photoId = randomUUID(),
    asset = 'sureimports/warehouse/' + randomBytes(24).toString('hex');
  await db.$transaction(async (tx) => {
    const row = await warehouseAccess(tx, actor, id, true);
    if (row.revision !== initial.revision)
      throw new WarehouseError(
        'The receipt changed. Refresh before uploading.',
      );
    const [count] = await tx.$queryRaw<
      Array<{ n: bigint }>
    >`SELECT COUNT(*) n FROM warehouse_photos WHERE workspaceId=${id} AND receiptId=${receiptId} AND status IN ('PENDING','READY')`;
    if (Number(count.n) >= 12)
      throw new WarehouseError('Use up to 12 inspection images per arrival.');
    await tx.$executeRaw`INSERT INTO warehouse_photos(id,workspaceId,receiptId,asset,name,mime,bytes,uploadedBy) VALUES(${photoId},${id},${receiptId},${asset},'Inspection photo.jpg','image/jpeg',${size},${actor.id})`;
  });
  try {
    await new Promise((resolve, reject) =>
      getCloudinary()
        .uploader.upload_stream(
          {
            public_id: asset,
            type: 'authenticated',
            resource_type: 'image',
            overwrite: false,
            format: 'jpg',
            transformation: [
              {
                width: 1800,
                height: 1800,
                crop: 'limit',
                quality: 'auto',
                flags: 'strip_profile',
              },
            ],
          },
          (error, result) => (error ? reject(error) : resolve(result)),
        )
        .end(bytes),
    );
    await db.$transaction(async (tx) => {
      const row = await warehouseAccess(tx, actor, id, true);
      if (row.revision !== initial.revision)
        throw new WarehouseError(
          'The receipt changed while uploading. Refresh and retry.',
        );
      const r = row.document.receipts.find((r) => r.id === receiptId)!;
      assertReceiptEditable(row.document, receiptId);
      r.photoIds.push(photoId);
      resetReceiptReview(r);
      const revision = row.revision + 1;
      await tx.$executeRaw`UPDATE warehouse_photos SET status='READY' WHERE id=${photoId}`;
      await tx.$executeRaw`UPDATE warehouse_workspaces SET data=${JSON.stringify(row.document)},revision=${revision},updatedAt=NOW(3) WHERE id=${id}`;
      await warehouseEvent(
        tx,
        row,
        actor,
        revision,
        'photo_added',
        'Inspection image added.',
        { photoId, receiptId },
        false,
      );
    });
  } catch (error) {
    await db.$executeRaw`UPDATE warehouse_photos SET status='FAILED' WHERE id=${photoId}`;
    await getCloudinary()
      .uploader.destroy(asset, {
        type: 'authenticated',
        resource_type: 'image',
      })
      .catch(() => {});
    throw error;
  }
  return { photoId };
}
export async function readWarehousePhoto(
  db: PrismaClient,
  actor: WarehouseActor,
  id: string,
  photoId: string,
) {
  const row = await warehouseAccess(db, actor, id);
  const receipt = row.document.receipts.find((r) =>
    r.photoIds.includes(photoId),
  );
  if (!receipt || (actor.kind === 'CUSTOMER' && !receipt.published))
    throw new WarehouseError('Image unavailable.', 404);
  const [photo] = await db.$queryRaw<
    Array<{ asset: string }>
  >`SELECT asset FROM warehouse_photos WHERE id=${photoId} AND workspaceId=${id} AND status='READY'`;
  if (!photo) throw new WarehouseError('Image unavailable.', 404);
  const url = getCloudinary().utils.private_download_url(photo.asset, 'jpg', {
    type: 'authenticated',
    resource_type: 'image',
    expires_at: Math.floor(Date.now() / 1000) + 60,
  });
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new WarehouseError('Image temporarily unavailable.', 503);
  return new Response(response.body, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
