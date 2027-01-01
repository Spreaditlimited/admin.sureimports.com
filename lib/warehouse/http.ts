import { WarehouseError, type WarehouseActor } from './policy';
export type WarehouseResolver = (
  request: Request,
  edit: boolean,
) => Promise<WarehouseActor>;
export const warehouseHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
export function warehouseFailure(error: unknown) {
  const known = error instanceof WarehouseError;
  return Response.json(
    {
      message: known
        ? error.message
        : 'Warehouse updates are temporarily unavailable. Please retry.',
    },
    { status: known ? error.status : 503, headers: warehouseHeaders },
  );
}
export async function warehouseRun(
  request: Request,
  resolve: WarehouseResolver,
  handler: (actor: WarehouseActor) => Promise<unknown>,
) {
  try {
    const edit = !['GET', 'HEAD'].includes(request.method);
    if (
      edit &&
      (request.headers.get('sec-fetch-site') === 'cross-site' ||
        (request.headers.get('origin') &&
          request.headers.get('origin') !== new URL(request.url).origin))
    )
      throw new WarehouseError('Submit changes from your dashboard.', 403);
    const actor = await resolve(request, edit);
    const result = await handler(actor);
    if (result instanceof Response) return result;
    return Response.json(result, { headers: warehouseHeaders });
  } catch (error) {
    return warehouseFailure(error);
  }
}
export async function warehouseBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new WarehouseError('Enter the required details.', 400);
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.length;
      if (length > 100000) {
        await reader.cancel();
        throw new WarehouseError('This update is too large.', 413);
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw Error();
    return value as Record<string, unknown>;
  } catch {
    throw new WarehouseError('Enter valid update details.', 400);
  }
}
