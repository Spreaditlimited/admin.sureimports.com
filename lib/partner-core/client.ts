export async function partnerCore(
  operation: string,
  actorSubject: string,
  input?: unknown,
) {
  const endpoint = process.env.PARTNER_CORE_ADMIN_API_URL,
    secret = process.env.PARTNER_CORE_INTERNAL_TOKEN;
  if (!endpoint || !secret)
    throw Error(
      'The separate partner service is not connected to this admin preview.',
    );
  const url = new URL(endpoint);
  if (
    url.protocol !== 'https:' &&
    !(
      process.env.NODE_ENV !== 'production' &&
      ['localhost', '127.0.0.1'].includes(url.hostname)
    )
  )
    throw Error('The partner service URL must use HTTPS.');
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ operation, actorSubject, input }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(
      result.error?.message ||
        'The partner service could not complete the action.',
    ) as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  return result.data;
}
