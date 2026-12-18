import { fezAccountKey } from './config';
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { warrantyBody, warrantyFailure } from '../warranty/http';
import { safeHeaders } from '../warranty/policy';
import { verifyFezWebhook } from './protocol';
export async function receiveFezWebhook(
  db: PrismaClient,
  request: Request,
  source: NodeJS.ProcessEnv = process.env,
) {
  if (source.WARRANTY_FEZ_ENABLED !== '1' || source.FEZ_WEBHOOK_ENABLED !== '1')
    return Response.json(
      { error: 'Webhook inactive.' },
      { status: 404, headers: safeHeaders },
    );
  try {
    const payload = await warrantyBody(request),
      timestamp = request.headers.get('x-timestamp');
    const verified = verifyFezWebhook({
      payload,
      timestamp,
      signature: request.headers.get('x-signature'),
      secret: source.FEZ_ORG_SECRET_KEY || '',
    });
    if (!verified)
      return Response.json(
        { error: 'Invalid webhook authentication.' },
        { status: 401, headers: safeHeaders },
      );
    const eventKey = createHash('sha256')
      .update(
        JSON.stringify([
          fezAccountKey(source),
          verified.orderNumber,
          verified.rawStatus,
          timestamp,
        ]),
      )
      .digest('hex');
    await db.$executeRaw`INSERT IGNORE INTO warranty_fez_inbox(eventKey,accountKey,trackingId,rawStatus,signedAt) VALUES(${eventKey},${fezAccountKey(source)},${verified.orderNumber},${verified.rawStatus},${new Date(Number(timestamp) * 1000)})`;
    return Response.json({ received: true }, { headers: safeHeaders });
  } catch (e) {
    return warrantyFailure(e);
  }
}
