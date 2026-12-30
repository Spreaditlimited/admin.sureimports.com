/** Purchasing access is deliberately exclusive of customer-facing operational access. */
export const BUYER_SERVICE = "procurement_buying";
export const WAREHOUSE_SERVICE = "procurement_warehouse";
export const FUNDING_SERVICE = "procurement_funding";
export const MAX_ACTIVE_CLAIMS = 5;
export function isBuyerOnly(status: string | null | undefined, keys: string[]) {
  return (
    status !== "L1" &&
    status !== "superadmin" &&
    (keys.some((k) => [BUYER_SERVICE, WAREHOUSE_SERVICE].includes(k)) ||
      (keys.length === 1 && keys.includes(FUNDING_SERVICE)))
  );
}
export function buyerRequestAllowed(path: string, method: string) {
  if (path === "/dashboard/procurement" || path === "/dashboard/profile")
    return method === "GET";
  if (path === "/api/admin/profile" || path === "/api/admin/settings/password")
    return ["GET", "PATCH"].includes(method);
  if (path === "/api/auth/me") return method === "GET";
  if (path === "/api/auth/logout") return method === "POST";
  if (
    path === "/api/procurement/buying" ||
    path === "/api/procurement/operations"
  )
    return method === "GET";
  if (/^\/api\/procurement\/orders\/[^/]+\/operations$/.test(path))
    return ["GET", "POST"].includes(method);
  if (/^\/api\/procurement\/orders\/[^/]+\/purchasing$/.test(path))
    return ["GET", "POST"].includes(method);
  return false;
}
export function validProcurementServices(keys: string[]) {
  const restricted = keys.find((k) =>
    [BUYER_SERVICE, WAREHOUSE_SERVICE].includes(k),
  );
  return !restricted || keys.every((k) => k === restricted);
}
export function toggleProcurementService(current: string[], key: string) {
  if (current.includes(key)) return current.filter((k) => k !== key);
  if ([BUYER_SERVICE, WAREHOUSE_SERVICE].includes(key)) return [key];
  return [
    ...current.filter((k) => ![BUYER_SERVICE, WAREHOUSE_SERVICE].includes(k)),
    key,
  ];
}
/** Display only task instructions, never contact details embedded in free text. */
export function buyerText(value: string | null | undefined) {
  return (value || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[contact hidden]")
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, "[contact hidden]")
    .replace(
      /(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\/\S+/gi,
      "[contact hidden]",
    );
}
