import { createHash, timingSafeEqual } from "node:crypto";
import { fezConfiguration, FezConfigurationError } from "./config";
export class FezApiError extends Error {
  constructor(
    public code: string,
    public uncertain = false,
    public retryAfter = 60,
  ) {
    super(code);
  }
}
type RecordValue = Record<string, any>;
const object = (v: unknown): RecordValue =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as RecordValue) : {};
export function ngnMinor(value: unknown): number {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(value ?? ""));
  if (!match) throw new FezApiError("FEZ_INVALID_AMOUNT");
  const result =
    Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(result))
    throw new FezApiError("FEZ_INVALID_AMOUNT");
  return result;
}
export function createFezClient(
  source: NodeJS.ProcessEnv = process.env,
  transport: typeof fetch = fetch,
  bookingScope: "warranty" | "shop" = "warranty",
) {
  const config = fezConfiguration(source);
  if (config.missingCredentials.length)
    throw new FezConfigurationError(
      "Missing Fez credentials: " + config.missingCredentials.join(", "),
    );
  const secret = source.FEZ_ORG_SECRET_KEY!.trim();
  let auth: { token: string; until: number } | null = null;
  async function request(
    path: string,
    method: string,
    body?: unknown,
    token?: string,
  ) {
    let response: Response;
    try {
      response = await transport(config.baseUrl + path, {
        method,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
        headers: {
          accept: "application/json",
          ...(body ? { "content-type": "application/json" } : {}),
          ...(token
            ? {
                authorization: `Bearer ${token}`,
                "secret-key": secret,
                secret_key: secret,
              }
            : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new FezApiError(
        "FEZ_NETWORK_OR_TIMEOUT",
        method === "POST" && path === "/order",
      );
    }
    const payload = object(await response.json().catch(() => null));
    if (
      !response.ok ||
      ["error", "failed", "failure"].includes(
        String(payload.status || "").toLowerCase(),
      )
    )
      throw new FezApiError(
        response.status === 429
          ? "FEZ_RATE_LIMIT"
          : `FEZ_REQUEST_REJECTED_${response.status}`,
        path === "/order" &&
          (response.status >= 500 || response.status === 408),
        Math.max(60, Number(response.headers.get("retry-after")) || 60),
      );
    return payload;
  }
  async function authenticate() {
    if (auth && auth.until > Date.now() + 30000) return auth.token;
    const data = await request("/user/authenticate", "POST", {
      user_id: source.FEZ_USER_ID!.trim(),
      password: source.FEZ_PASSWORD!,
    });
    const details = object(data.authDetails),
      token = details.authToken;
    if (typeof token !== "string" || !token)
      throw new FezApiError("FEZ_AUTH_FAILED");
    const returnedSecret = object(data.orgDetails)["secret-key"];
    if (typeof returnedSecret === "string") {
      const a = createHash("sha256").update(secret).digest(),
        b = createHash("sha256").update(returnedSecret.trim()).digest();
      if (!timingSafeEqual(a, b))
        throw new FezApiError("FEZ_ORGANIZATION_KEY_MISMATCH");
    }
    // Provider expiry strings have no timezone. Cache conservatively, never log tokens.
    auth = { token, until: Date.now() + 4 * 60000 };
    return token;
  }
  async function call(path: string, method = "GET", body?: unknown) {
    return request(path, method, body, await authenticate());
  }
  function tracking(data: RecordValue, reference?: string) {
    const d = object(data.data),
      order = object(data.order),
      numbers = object(data.orderNos);
    const id =
      (reference ? numbers[reference] : undefined) ||
      d.orderNumber ||
      d.orderNo ||
      order.orderNo ||
      order.orderNumber ||
      data.orderNumber;
    return {
      trackingId: typeof id === "string" ? id : "",
      rawStatus: String(
        order.orderStatus ||
          d.orderStatus ||
          d.status ||
          data.orderStatus ||
          "",
      ),
      trackingUrl: "",
    };
  }
  return {
    checkConnection: async () => {
      await authenticate();
      return { authenticated: true, environment: config.environment };
    },
    quote: async (input: {
      fromState: string;
      toState: string;
      weightKg: number;
    }) => {
      const p = await call("/order/cost", "POST", {
        state: input.toState,
        pickUpState: input.fromState,
        weight: input.weightKg,
      });
      // An authoritative total is required; published examples have ambiguous component totals.
      const totalMinor = ngnMinor(p.totalCost ?? object(p.data).totalCost);
      if (totalMinor < 1) throw new FezApiError("FEZ_QUOTE_TOTAL_UNAVAILABLE");
      return { totalMinor, currency: "NGN" as const };
    },
    create: async (payload: Array<Record<string, unknown>>) => {
      if (
        !(bookingScope === "shop"
          ? source.FEZ_DELIVERIES_ENABLED === "1" &&
            source.FEZ_DELIVERY_BOOKING_ENABLED === "1"
          : config.bookingEnabled)
      )
        throw new FezApiError("FEZ_LIVE_BOOKING_DISABLED");
      const result = tracking(
        await call("/order", "POST", payload),
        String(payload[0]?.uniqueID || ""),
      );
      if (!result.trackingId)
        throw new FezApiError("FEZ_CREATE_RESULT_UNCERTAIN", true);
      return result;
    },
    search: async (reference: string) => {
      try {
        return tracking(
          await call("/orders/search/" + encodeURIComponent(reference)),
        );
      } catch (e) {
        if (e instanceof FezApiError && e.code === "FEZ_REQUEST_REJECTED_404")
          return { trackingId: "", rawStatus: "", trackingUrl: "" };
        throw e;
      }
    },
    track: async (id: string) => {
      const p = await call("/order/track/" + encodeURIComponent(id));
      const result = tracking(p);
      if (result.trackingId && result.trackingId !== id)
        throw new FezApiError("FEZ_TRACKING_REFERENCE_MISMATCH");
      if (!result.rawStatus)
        throw new FezApiError("FEZ_TRACKING_STATUS_UNAVAILABLE");
      return { ...result, trackingId: result.trackingId || id };
    },
  };
}
export type FezClient = ReturnType<typeof createFezClient>;
