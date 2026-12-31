import { randomBytes } from "node:crypto";
export function generateAdminPassword() {
  return randomBytes(18).toString("base64url");
}
export function adminPasswordError(value: unknown): string | null {
  return typeof value !== "string" ||
    value.length < 12 ||
    value.length > 72 ||
    Buffer.byteLength(value, "utf8") > 72
    ? "Use a password between 12 and 72 characters."
    : null;
}
export function adminSessionIsCurrent(
  marker: string | null,
  tokenMarker: unknown,
) {
  return !marker?.startsWith("ADMIN_SESSION_") || marker === tokenMarker;
}
