import 'server-only';
import { getCloudinary } from '@/lib/cloudinary/config';
import { randomUUID, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { attachmentStorage } from '@/lib/support/attachment-storage';
import { inspectAttachment } from '@/lib/support/attachment-policy';
import { warrantyStore } from './store';
import { WarrantyError, safeHeaders, text } from './policy';
import { warrantyRun, warrantyFailure, type WarrantyResolver } from './http';
export function warrantyEvidence(
  db: PrismaClient,
  resolve: WarrantyResolver,
  storage = attachmentStorage,
) {
  return (request: Request, id: string, fileId?: string) =>
    warrantyRun(request, resolve, async (actor) => {
      const c = await warrantyStore(db).access(actor, id);
      if (fileId) {
        const [file] = await db.$queryRaw<
          Array<{ asset: string; name: string; resourceType: string }>
        >`SELECT asset,name,resourceType FROM warranty_evidence WHERE id=${fileId} AND claimId=${id} AND status='READY'`;
        if (!file) throw new WarrantyError(404, 'Evidence file unavailable.');
        // Binary responses are returned outside the JSON wrapper below.
        return { download: file };
      }
      if (actor.kind === 'ADMIN' && !actor.canEdit)
        throw new WarrantyError(403, 'Evidence upload is not permitted.');
      if (['RESOLVED', 'CANCELLED', 'DECLINED'].includes(c.stage))
        throw new WarrantyError(
          409,
          'Reopen this case before adding evidence.',
        );
      const reader = request.body?.getReader();
      if (!reader) throw new WarrantyError(400, 'Choose a file.');
      let size = 0;
      const chunks: Uint8Array[] = [];
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 3 * 1024 * 1024) {
            await reader.cancel();
            throw new WarrantyError(413, 'Choose a photo or PDF up to 3 MB.');
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const bytes = Buffer.concat(chunks);
      let file;
      try {
        file = inspectAttachment(
          bytes,
          decodeURIComponent(request.headers.get('x-file-name') || 'Evidence'),
        );
      } catch {
        throw new WarrantyError(
          415,
          'Choose a valid JPG, PNG, WebP or PDF up to 3 MB.',
        );
      }
      const fileKey = randomUUID(),
        asset = 'sureimports/warranty/' + randomBytes(24).toString('hex');
      await db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM warranty_claims WHERE id=${id} FOR UPDATE`;
        if (!rows.length) throw new WarrantyError(404, 'Claim unavailable.');
        const [count] = await tx.$queryRaw<
          Array<{ n: bigint }>
        >`SELECT COUNT(*) AS n FROM warranty_evidence WHERE claimId=${id} AND (status IN ('READY','PENDING') OR createdAt>DATE_SUB(NOW(3),INTERVAL 1 DAY))`;
        if (Number(count.n) >= 12)
          throw new WarrantyError(
            409,
            'This case has reached its 12-file limit. Contact our team for help.',
          );
        await tx.$executeRaw`INSERT INTO warranty_evidence(id,claimId,actorId,asset,name,resourceType,bytes) VALUES(${fileKey},${id},${actor.id},${asset},${text(file.name, 'filename', 160)},'raw',${bytes.length})`;
      });
      try {
        await storage.upload(asset, bytes);
        await db.$transaction(async (tx) => {
          await tx.$executeRaw`UPDATE warranty_evidence SET status='READY' WHERE id=${fileKey}`;
          await tx.$executeRaw`INSERT INTO warranty_events(claimId,actorId,actorKind,kind,stage,body) VALUES(${id},${actor.id},${actor.kind},'EVIDENCE',${c.stage},${'Evidence added: ' + file.name})`;
          if (c.stage !== 'DRAFT')
            await tx.$executeRaw`INSERT INTO warranty_notifications(claimId,eventId) SELECT ${id},LAST_INSERT_ID()`;
          await tx.$executeRaw`UPDATE warranty_claims SET revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
        });
      } catch {
        await db.$executeRaw`UPDATE warranty_evidence SET status='FAILED' WHERE id=${fileKey}`;
        throw new WarrantyError(
          503,
          'Upload failed. Your claim is saved; retry the evidence upload.',
        );
      }
      return { ok: true };
    })
      .then(async (response) => {
        if (!fileId || !response.ok) return response;
        const data = await response.json();
        return new Response(
          await (data.download.resourceType === 'video'
            ? fetch(
                getCloudinary().utils.private_download_url(
                  data.download.asset,
                  data.download.name.split('.').pop(),
                  {
                    resource_type: 'video',
                    type: 'authenticated',
                    expires_at: Math.floor(Date.now() / 1000) + 60,
                  },
                ),
                { cache: 'no-store', signal: AbortSignal.timeout(20000) },
              ).then((response) => {
                if (!response.ok) throw new Error('File unavailable');
                return response.body;
              })
            : storage.download(data.download.asset)),
          {
            headers: {
              ...safeHeaders,
              'Content-Type': 'application/octet-stream',
              'Content-Disposition': `attachment; filename="${data.download.name.replaceAll('"', '')}"`,
              'Content-Security-Policy': "sandbox; default-src 'none'",
            },
          },
        );
      })
      .catch(warrantyFailure);
}
