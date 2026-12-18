import 'server-only';
import { randomUUID, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { getCloudinary } from '@/lib/cloudinary/config';
import { warrantyRun, warrantyBody, type WarrantyResolver } from './http';
import { WarrantyError, text } from './policy';
import { warrantyStore } from './store';
export function videoEndpoints(db: PrismaClient, resolve: WarrantyResolver) {
  return (request: Request, id: string) =>
    warrantyRun(request, resolve, async (actor) => {
      if (process.env.WARRANTY_VIDEO_ENABLED !== '1')
        throw new WarrantyError(
          404,
          'Fault video uploads are not available yet. Photos and PDFs can still be added.',
        );
      const claim = await warrantyStore(db).access(actor, id);
      if (actor.kind === 'ADMIN' && !actor.canEdit)
        throw new WarrantyError(403, 'Upload access required.');
      if (['RESOLVED', 'DECLINED', 'CANCELLED'].includes(claim.stage))
        throw new WarrantyError(409, 'Reopen the case before adding evidence.');
      const body = await warrantyBody(request);
      const cloud = getCloudinary();
      if (body.action === 'prepare') {
        const fileId = randomUUID(),
          asset = 'sureimports/warranty/' + randomBytes(24).toString('hex');
        await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM warranty_claims WHERE id=${id} FOR UPDATE`;
          const [count] = await tx.$queryRaw<
            Array<{ n: bigint }>
          >`SELECT COUNT(*) AS n FROM warranty_evidence WHERE claimId=${id} AND (status IN ('READY','PENDING') OR createdAt>DATE_SUB(NOW(3),INTERVAL 1 DAY))`;
          const [videos] = await tx.$queryRaw<
            Array<{ n: bigint }>
          >`SELECT COUNT(*) AS n FROM warranty_evidence WHERE claimId=${id} AND resourceType='video' AND (status IN ('READY','PENDING') OR createdAt>DATE_SUB(NOW(3),INTERVAL 1 DAY))`;
          if (Number(count.n) >= 12 || Number(videos.n) >= 1)
            throw new WarrantyError(
              409,
              'A fault video is already uploaded or awaiting completion. Contact our team if you need to replace it.',
            );
          await tx.$executeRaw`INSERT INTO warranty_evidence(id,claimId,actorId,asset,name,resourceType) VALUES(${fileId},${id},${actor.id},${asset},'Fault video','video')`;
        });
        const params = {
          timestamp: Math.floor(Date.now() / 1000),
          public_id: asset,
          type: 'authenticated',
          overwrite: false,
          allowed_formats: 'mp4,webm,mov',
        };
        return {
          fileId,
          params,
          signature: cloud.utils.api_sign_request(
            params,
            process.env.CLOUDINARY_API_SECRET!,
          ),
          apiKey: process.env.CLOUDINARY_API_KEY,
          cloudName: process.env.CLOUDINARY_CLOUD_NAME,
          maxBytes: 50 * 1024 * 1024,
          maxDuration: 60,
        };
      }
      if (body.action !== 'complete')
        throw new WarrantyError(400, 'Unknown video action.');
      const fileId = text(body.fileId, 'video identifier', 36, 36);
      const [file] = await db.$queryRaw<
        Array<{ asset: string; status: string }>
      >`SELECT asset,status FROM warranty_evidence WHERE id=${fileId} AND claimId=${id} AND actorId=${actor.id} AND resourceType='video'`;
      if (!file) throw new WarrantyError(404, 'Video upload not found.');
      if (file.status === 'READY') return { ok: true };
      if (file.status !== 'PENDING')
        throw new WarrantyError(409, 'This upload is no longer active.');
      const resource = await cloud.api.resource(file.asset, {
        resource_type: 'video',
        type: 'authenticated',
      });
      if (
        resource.bytes > 50 * 1024 * 1024 ||
        !resource.bytes ||
        resource.duration > 60 ||
        !resource.duration ||
        !['mp4', 'webm', 'mov'].includes(resource.format)
      ) {
        await cloud.uploader.destroy(file.asset, {
          resource_type: 'video',
          type: 'authenticated',
          invalidate: true,
        });
        await db.$executeRaw`UPDATE warranty_evidence SET status='FAILED' WHERE id=${fileId}`;
        throw new WarrantyError(
          400,
          'Choose an MP4, WebM or MOV video up to 50 MB and 60 seconds.',
        );
      }
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM warranty_claims WHERE id=${id} FOR UPDATE`;
        const updated =
          await tx.$executeRaw`UPDATE warranty_evidence SET status='READY',bytes=${resource.bytes},name=${'Fault video.' + resource.format} WHERE id=${fileId} AND status='PENDING'`;
        if (updated) {
          await tx.$executeRaw`INSERT INTO warranty_events(claimId,actorId,actorKind,kind,stage,body) VALUES(${id},${actor.id},${actor.kind},'EVIDENCE',${claim.stage},'A private fault video was added.')`;
          if (claim.stage !== 'DRAFT')
            await tx.$executeRaw`INSERT INTO warranty_notifications(claimId,eventId) SELECT ${id},LAST_INSERT_ID()`;
          await tx.$executeRaw`UPDATE warranty_claims SET revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
        }
      });
      return { ok: true };
    });
}
