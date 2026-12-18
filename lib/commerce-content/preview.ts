import { createHmac, timingSafeEqual } from 'node:crypto';
export type CommercePreview = {
  key: string;
  revision: number;
  expires: number;
};
export function signCommercePreview(input: CommercePreview, secret: string) {
  if (secret.length < 32)
    throw Error('Configure a strong commerce preview secret');
  const body = Buffer.from(JSON.stringify(input)).toString('base64url');
  return (
    body + '.' + createHmac('sha256', secret).update(body).digest('base64url')
  );
}
export function readCommercePreview(
  token: string | undefined,
  secret: string | undefined,
): CommercePreview | null {
  if (!token || !secret || secret.length < 32 || token.length > 2000)
    return null;
  const [body, signature, ...rest] = token.split('.');
  if (rest.length || !signature) return null;
  const expected = createHmac('sha256', secret)
    .update(body)
    .digest('base64url');
  if (
    signature.length !== expected.length ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  )
    return null;
  try {
    const value = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (
      typeof value.key !== 'string' ||
      !Number.isSafeInteger(value.revision) ||
      value.revision < 1 ||
      !Number.isSafeInteger(value.expires) ||
      value.expires < Date.now() ||
      value.expires > Date.now() + 16 * 60 * 1000
    )
      return null;
    return value;
  } catch {
    return null;
  }
}
