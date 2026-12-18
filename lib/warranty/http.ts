import {
  WarrantyError,
  identityPattern,
  record,
  safeHeaders,
  trustedWarrantyMutation,
} from './policy';
import { warrantyStore, type WarrantyActor } from './store';
import type { PrismaClient } from '@prisma/client';
export const warrantyEnabled = () => process.env.WARRANTY_ENABLED === '1';
export async function warrantyBody(request: Request) {
  if (
    !(request.headers.get('content-type') || '').startsWith('application/json')
  )
    throw new WarrantyError(415, 'Use a JSON request.');
  const reader = request.body?.getReader();
  if (!reader) throw new WarrantyError(400, 'Missing request.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 32000) {
        await reader.cancel();
        throw new WarrantyError(413, 'This request is too large.');
      }
      chunks.push(value);
    }
    return record(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch (e) {
    if (e instanceof WarrantyError) throw e;
    throw new WarrantyError(400, 'Check the submitted details.');
  } finally {
    reader.releaseLock();
  }
}
export function warrantyFailure(error: unknown) {
  const duplicate =
    (error as { code?: string })?.code === 'P2002' ||
    String((error as { meta?: { code?: string } })?.meta?.code) === '1062';
  const status =
    error instanceof WarrantyError ? error.status : duplicate ? 409 : 503;
  return Response.json(
    {
      error:
        error instanceof WarrantyError
          ? error.message
          : duplicate
            ? 'An active claim or payment reference already exists. Reload the case.'
            : 'Warranty services are temporarily unavailable. Please retry or contact our team.',
    },
    { status, headers: safeHeaders },
  );
}
export type WarrantyResolver = (edit: boolean) => Promise<WarrantyActor | null>;
export async function warrantyRun(
  request: Request,
  resolve: WarrantyResolver,
  work: (actor: WarrantyActor) => Promise<unknown>,
) {
  try {
    if (!warrantyEnabled())
      throw new WarrantyError(404, 'Warranty claims are not available here.');
    const mutation = !['GET', 'HEAD'].includes(request.method);
    if (mutation && !trustedWarrantyMutation(request))
      throw new WarrantyError(
        403,
        'Send this request from your warranty workspace.',
      );
    const actor = await resolve(mutation);
    if (!actor)
      throw new WarrantyError(401, 'Sign in with an authorised account.');
    const result = await work(actor);
    return Response.json(
      JSON.parse(
        JSON.stringify(result, (_, value) =>
          typeof value === 'bigint' ? Number(value) : value,
        ),
      ),
      { headers: safeHeaders },
    );
  } catch (error) {
    return warrantyFailure(error);
  }
}
export function warrantyEndpoints(db: PrismaClient, resolve: WarrantyResolver) {
  const store = warrantyStore(db);
  const idCheck = (id: string) => {
    if (!identityPattern.test(id))
      throw new WarrantyError(404, 'Warranty claim not found.');
    return id;
  };
  return {
    list: (request: Request) =>
      warrantyRun(request, resolve, async (actor) => ({
        claims: await store.list(actor),
        staff:
          actor.kind === 'ADMIN'
            ? await db.$queryRaw`SELECT pidUser,userFirstname,userLastname FROM admin WHERE userStatus IN ('superadmin','L1') OR EXISTS (SELECT 1 FROM admin_permissions p WHERE p.pidUser=admin.pidUser AND p.serviceKey='warranty_claims' AND p.canView=TRUE AND p.canEdit=TRUE) ORDER BY userFirstname LIMIT 100`
            : [],
        canEdit: actor.kind === 'CUSTOMER' || !!actor.canEdit,
        canFinance: !!actor.canFinance,
        notificationsEnabled:
          process.env.WARRANTY_NOTIFICATIONS_ENABLED === '1',
        videoEnabled: process.env.WARRANTY_VIDEO_ENABLED === '1',
        fezEnabled: process.env.WARRANTY_FEZ_ENABLED === '1',
      })),
    purchases: (request: Request) =>
      warrantyRun(request, resolve, async (actor) => ({
        purchases: await store.purchases(actor),
      })),
    create: (request: Request) =>
      warrantyRun(request, resolve, async (actor) =>
        store.create(actor, await warrantyBody(request)),
      ),
    read: (request: Request, id: string) =>
      warrantyRun(request, resolve, (actor) => store.read(actor, idCheck(id))),
    change: (request: Request, id: string) =>
      warrantyRun(request, resolve, async (actor) => {
        const body = await warrantyBody(request);
        return body.action === 'accept'
          ? store.accept(actor, idCheck(id), body)
          : store.mutate(actor, idCheck(id), body);
      }),
  };
}
