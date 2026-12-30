/** Keep country codes and leading zeroes; never guess a country for an admin. */
export function normalizeAdminPhone(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^[+\d\s().-]+$/.test(raw)) throw new Error("Enter a valid phone number.");
  const compact = raw.replace(/[\s().-]/g, "");
  const normalized = compact.startsWith("00") ? "+" + compact.slice(2) : compact;
  if (!/^\+?\d{7,15}$/.test(normalized)) throw new Error("Enter a phone number with 7 to 15 digits, including the country code where needed.");
  return normalized;
}
