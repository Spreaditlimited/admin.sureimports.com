import { AsyncLocalStorage } from "node:async_hooks";
import { requireAdmin } from "@/app/api/invoicing/_lib/invoicing";
import { beginActivity, finishActivity } from "./store";
import { outcomeFor, requestActivityDetails } from "./policy";
const context = new AsyncLocalStorage<{ changes: unknown }>();
export function describeActivity(changes: unknown) {
  const current = context.getStore();
  if (current) current.changes = changes;
}
async function boundedJson(body: ReadableStream<Uint8Array> | null) {
  if (!body) return null;
  const reader = body.getReader();
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.length;
      if (bytes > 32000) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(next.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
// This preserves the original handler's authentication and permissions. It grants no access.
export function withAdminActivity<T extends (...args: any[]) => any>(
  route: string,
  handler: T,
): T {
  return (async (...args: Parameters<T>) => {
    if (context.getStore()) return handler(...args);
    const actor = await requireAdmin();
    if (!actor) {
      if (route.startsWith("/api/cron/") || route === "/api/auth/logout")
        return handler(...args);
      return Response.json(
        { message: "Sign in with an authorised admin account." },
        { status: 401 },
      );
    }
    const request = args[0] as Request | undefined;
    const method = request?.method || "POST";
    const input = request?.headers
      .get("content-type")
      ?.includes("application/json")
      ? await boundedJson(request.clone().body)
      : null;
    const details = requestActivityDetails(input);
    const params =
      args[1] && typeof args[1] === "object" && "params" in args[1]
        ? await args[1].params
        : {};
    const safeParams = requestActivityDetails(params);
    delete safeParams.fields;
    Object.assign(details, safeParams);
    if (request) {
      const query = requestActivityDetails(
        Object.fromEntries(new URL(request.url).searchParams),
      );
      delete query.fields;
      Object.assign(details, query);
    }
    const target = Object.entries(details).find(
      ([k, v]) =>
        /^(pid|id$|orderId|saleId|reference)/.test(k) && typeof v === "string",
    )?.[1];
    let id: string;
    try {
      id = await beginActivity(
        actor,
        route,
        method,
        details,
        typeof target === "string" ? target : null,
      );
    } catch {
      console.error("Admin action blocked: activity storage unavailable", {
        route,
      });
      if (route === "/api/auth/logout") return handler(...args);
      return Response.json(
        {
          message:
            "Activity recording is unavailable. No action was started; please retry shortly.",
        },
        { status: 503 },
      );
    }
    return context.run({ changes: null }, async () => {
      try {
        const response = await handler(...args);
        const status = response instanceof Response ? response.status : 200;
        const output =
          response instanceof Response &&
          response.headers.get("content-type")?.includes("application/json")
            ? await boundedJson(response.clone().body)
            : response;
        const result = {
          response: requestActivityDetails(output),
          changes: context.getStore()?.changes || null,
        };
        try {
          await finishActivity(
            id,
            response instanceof Response &&
              response.headers
                .get("content-type")
                ?.includes("application/json") &&
              output === null
              ? "PENDING"
              : outcomeFor(status, output),
            status,
            result,
          );
        } catch {
          console.error("Admin activity outcome could not be recorded", {
            activityId: id,
            route,
          });
        }
        return response;
      } catch (error) {
        try {
          const redirected =
            typeof (error as { digest?: string })?.digest === "string" &&
            (error as { digest: string }).digest.startsWith("NEXT_REDIRECT;");
          await finishActivity(
            id,
            redirected ? "REDIRECTED" : "FAILED",
            redirected ? 303 : 500,
          );
        } catch {
          console.error("Admin activity outcome could not be recorded", {
            activityId: id,
            route,
          });
        }
        throw error;
      }
    });
  }) as T;
}
