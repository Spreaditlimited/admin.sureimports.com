export const ACTIVITY_MODULES = {
  warehouse: "China warehouse",
  shop: "Shop & wholesale",
  vehicles: "Vehicles",
  invoicing: "Invoicing",
  payments: "Payments & refunds",
  procurement: "Procurement",
  shipping: "Shipping",
  customers: "Customers & partners",
  affiliates: "Affiliates",
  warranty: "Warranty",
  content: "Website & content",
  marketing: "Marketing",
  settings: "Settings & access",
  support: "Customer support",
  other: "Other operations",
} as const;
export type ActivityModule = keyof typeof ACTIVITY_MODULES;
export function activityModule(route: string): ActivityModule {
  if(route.startsWith("/api/warehouse"))return "warehouse";
  if (/group-buy/.test(route)) return "shop";
  if (/vehicle/.test(route)) return "vehicles";
  if (/store|commerce-content|wholesale|catalog/.test(route)) return "shop";

  if (/invoic/.test(route)) return "invoicing";
  if (/warranty/.test(route)) return "warranty";
  if (/affiliate/.test(route)) return "affiliates";
  if (/business-finance|refund|payout|financial|payment|wallet/.test(route)) return "payments";
  if (/procurement|status-processing|pay-supplier|supplier/.test(route))
    return "procurement";
  if (/shipping/.test(route) || route.startsWith("/api/deliveries"))
    return "shipping";
  if (/customer|partner/.test(route)) return "customers";
  if (/marketing|social/.test(route)) return "marketing";
  if (/support/.test(route)) return "support";
  if (/blog|post|video|intelligence|website-faqs/.test(route)) return "content";
  if (
    /admin|settings|exchange|charge|company|auth|dashboard-features/.test(route)
  )
    return "settings";
  return "other";
}
const forbidden =
  /password|secret|token|authorization|cookie|captcha|otp|passcode|private.?key|api.?key|credential|bank.?account|card.?number|cvv/i;
export function safeActivityDetails(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[truncated]";
  if (value === null || typeof value === "boolean" || typeof value === "number")
    return value;
  if (typeof value === "string") return value.slice(0, 1200);
  if (Array.isArray(value))
    return value.slice(0, 40).map((v) => safeActivityDetails(v, depth + 1));
  if (!value || typeof value !== "object") return null;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !forbidden.test(key))
      .slice(0, 40)
      .map(([key, v]) => [key, safeActivityDetails(v, depth + 1)]),
  );
}
export function requestActivityDetails(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const body = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  // Only operational identifiers and enumerated state are retained from requests.
  for (const [key, v] of Object.entries(body)) {
    if (forbidden.test(key)) continue;
    if (
      /^(pid[A-Z]\w*|id|orderId|saleId|reference|newStatus|status|userStatus|action|store|currency|amount|productVisibility)$/.test(
        key,
      ) &&
      (typeof v === "boolean" ||
        typeof v === "number" ||
        (typeof v === "string" && /^[a-zA-Z0-9_.: -]{1,191}$/.test(v)))
    )
      result[key] = v;
  }
  if (Array.isArray(body.serviceKeys))
    result.serviceKeys = body.serviceKeys
      .filter((v) => typeof v === "string" && /^[a-z_]{1,64}$/.test(v))
      .slice(0, 40);
  result.fields = Object.keys(body)
    .filter((k) => !forbidden.test(k))
    .slice(0, 40);
  return result;
}
export function outcomeFor(status: number, body: unknown) {
  if (status === 401 || status === 403) return "DENIED";
  if (status >= 400) return "FAILED";
  if (status >= 300) return "REDIRECTED";
  const data = body as {
    statusx?: unknown;
    success?: unknown;
    ok?: unknown;
    error?: unknown;
  } | null;
  if (
    data?.success === false ||
    data?.ok === false ||
    data?.error ||
    (typeof data?.statusx === "string" &&
      /ERROR|FAIL|INVALID|UNAUTH|FORBIDDEN|NOT_FOUND/i.test(data.statusx))
  )
    return "FAILED";
  return "SUCCEEDED";
}
export function activityLabel(route: string, method: string) {
  const clearLabels: Record<string, string> = {
    "/api/website-faqs": "Update website FAQs",
    "/api/procurement/assistance/expire":
      "Expire procurement assistance requests",
    "/api/crud/store/create": "Add shop product",
    "/api/crud/store/update": "Update shop product",
    "/api/crud/store/delete": "Delete shop product",
    "/api/crud/store/toggle-visibility": "Change product visibility",
    "/api/crud/admin/create": "Add admin",
    "/api/crud/admin/delete": "Remove admin",
    "/api/crud/admin/permissions": "Update admin permissions",
    "/api/crud/admin/password": "Generate or reset admin password",
    "/api/admin/settings/password": "Change admin password",
    "/api/admin/licence/certificate": "View NCC licence certificate",
    "/api/wallets/credit": "Record wallet credit",
    "/api/wallets/debit": "Record wallet debit",
    "/api/marketing/email/test-send": "Send test email",
  };
  if (clearLabels[route]) return clearLabels[route];
  if (route.includes(":")) {
    const name = route
      .split(":")
      .at(-1)!
      .replace(/Action$/, "")
      .replace(/([a-z])([A-Z])/g, "$1 $2");
    return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
  }

  if (route === "/api/store-sales/update-status")
    return "Update shop order status";
  if (route === "/api/deliveries") return "Create delivery draft";
  if (route === "/api/deliveries/request") return "Manage Fez delivery";
  if (route === "/api/store-sales/ncc-export")
    return "Generate NCC IMEI workbook";
  if (route === "/api/store-sales/devices") return "Save phone identifiers";
  if (route.includes("/store-sales/receipt/")) return "Download shop receipt";
  if (route === "/api/procurement/buyer-settings") return "Change buyer order limit";
  if (route === "/api/auth/logout") return "Sign out";
  if (route === "/api/auth/login") return "Sign in";
  if (route === "/api/social/meta/callback") return "Connect social account";
  const words = route
    .replace(/^\/api\//, "")
    .split("/")
    .filter((s) => !s.startsWith("[") && !["crud", "route"].includes(s))
    .map((s) => s.replaceAll("-", " "));
  return `${method === "GET" ? "Download" : method === "DELETE" ? "Delete" : method === "POST" ? "Submit" : "Update"} ${words.join(" · ")}`;
}
