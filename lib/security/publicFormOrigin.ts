/** Same-origin forms only; account for Next's loopback URL normalization in dev. */
export function validPublicFormOrigin(request: Request): boolean {
  const value = request.headers.get("origin");
  if (!value) return true;
  try {
    const origin = new URL(value);
    const target = new URL(request.url);
    if (origin.origin === target.origin) return true;
    if (process.env.NODE_ENV !== "development" || process.env.VERCEL === "1")
      return false;
    const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
    return (
      loopback.has(origin.hostname) &&
      (loopback.has(target.hostname) || target.hostname === "0.0.0.0") &&
      request.headers.get("host") === origin.host &&
      origin.protocol === target.protocol &&
      origin.port === target.port
    );
  } catch {
    return false;
  }
}
