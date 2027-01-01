/** Purchasing access is deliberately exclusive of customer-facing operational access. */
export const BUYER_SERVICE = "procurement_buying";
export const WAREHOUSE_SERVICE = "procurement_warehouse";
export const FUNDING_SERVICE = "procurement_funding";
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
  if(keys.includes(BUYER_SERVICE))return keys.every(k=>k===BUYER_SERVICE);
  if(keys.includes(WAREHOUSE_SERVICE))return keys.every(k=>k===WAREHOUSE_SERVICE||k==='warehouse');
  if(keys.includes('warehouse')&&!keys.includes('procurement')&&!keys.includes('shipping_only'))return keys.every(k=>k==='warehouse');
  return true;
}
export function toggleProcurementService(current: string[], key: string) {
  if(current.includes(key))return current.filter(k=>k!==key);
  if(key===BUYER_SERVICE)return [key];
  if(key===WAREHOUSE_SERVICE)return current.includes('warehouse')?[key,'warehouse']:[key];
  if(key==='warehouse'){
    if(current.includes(WAREHOUSE_SERVICE))return [WAREHOUSE_SERVICE,'warehouse'];
    if(current.includes('procurement')||current.includes('shipping_only'))return [...current.filter(k=>k!==BUYER_SERVICE),'warehouse'];
    return ['warehouse'];
  }
  return [...current.filter(k=>![BUYER_SERVICE,WAREHOUSE_SERVICE].includes(k)&&!(k==='warehouse'&&!['procurement','shipping_only'].includes(key)&&!current.some(k=>['procurement','shipping_only'].includes(k)))),key];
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
