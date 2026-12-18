import type { PrismaClient } from '@prisma/client';
import { getCloudinary } from '@/lib/cloudinary/config';
export async function cleanupWarrantyUploads(db: PrismaClient) {
  const rows = await db.$queryRaw<
    Array<{ id: string; asset: string }>
  >`SELECT id,asset FROM warranty_evidence WHERE status IN ('PENDING','FAILED') AND createdAt<DATE_SUB(NOW(3),INTERVAL 1 DAY) ORDER BY createdAt LIMIT 3`;
  let removed = 0,
    failed = 0;
  for (const row of rows) {
    try {
      // Upload signatures don't bind a Cloudinary resource type. Sweep every type for this generated ID.
      for (const resource_type of ['raw', 'video', 'image'] as const) {
        const result = await getCloudinary().uploader.destroy(row.asset, {
          resource_type,
          type: 'authenticated',
          invalidate: true,
        });
        if (!['ok', 'not found'].includes(result.result))
          throw Error('Cleanup not confirmed');
      }
      await db.$executeRaw`UPDATE warranty_evidence SET status='REMOVED' WHERE id=${row.id} AND status IN ('PENDING','FAILED')`;
      removed++;
    } catch {
      failed++;
    }
  }
  return { removed, failed };
}
