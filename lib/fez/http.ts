import { createHash, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import {
  warrantyRun,
  warrantyBody,
  type WarrantyResolver,
} from "../warranty/http";
import { fezBookingStore } from "./store";
export function fezEndpoints(db: PrismaClient, resolve: WarrantyResolver) {
  const store = fezBookingStore(db);
  return {
    read: (request: Request, id: string) =>
      warrantyRun(request, resolve, (actor) => store.read(actor, id)),
    change: (request: Request, id: string) =>
      warrantyRun(request, resolve, async (actor) =>
        store.change(actor, id, await warrantyBody(request)),
      ),
  };
}
export function internalFezAuthorised(
  request: Request,
  source: NodeJS.ProcessEnv = process.env,
) {
  const expected = source.FEZ_INTERNAL_SECRET?.trim();
  if (!expected || expected.length < 32) return false;
  const got = request.headers.get("authorization") || "";
  return timingSafeEqual(
    createHash("sha256")
      .update("Bearer " + expected)
      .digest(),
    createHash("sha256").update(got).digest(),
  );
}
export async function kickFezJob(id: string, scope?: "shop") {
  const secret = process.env.FEZ_INTERNAL_SECRET,
    url = process.env.FEZ_SERVICE_URL;
  if (!secret || !url) return;
  try {
    const parsed = new URL(url);
    const local =
      process.env.NODE_ENV === "development" &&
      ["localhost", "127.0.0.1"].includes(parsed.hostname) &&
      parsed.protocol === "http:";
    if (
      !local &&
      !(
        parsed.origin === "https://www.sureimports.com" &&
        parsed.pathname === "/"
      )
    )
      throw Error("Invalid service URL");
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await fetch(new URL("/api/internal/fez/process", url), {
        method: "POST",
        redirect: "error",
        headers: {
          authorization: "Bearer " + secret,
          "content-type": "application/json",
        },
        body: JSON.stringify({ jobId: id, ...(scope ? { scope } : {}) }),
        cache: "no-store",
        signal: AbortSignal.timeout(28000),
      });
      if (!response.ok) break;
      const result = await response.json();
      if (!result.deferred) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  } catch {
    console.error("Fez request remains queued for scheduled reconciliation.");
  }
}
