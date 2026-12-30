import { GroupBuyError } from "./policy";
/** Bounded JSON input for authenticated customer and admin mutations. */
export async function readGroupBody(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new GroupBuyError("Expected a JSON request.", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new GroupBuyError("Request body is required.", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 32000) {
        await reader.cancel();
        throw new GroupBuyError("This request is too large.", 413);
      }
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    reader.releaseLock();
  }
}
