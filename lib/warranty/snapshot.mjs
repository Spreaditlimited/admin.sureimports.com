export const coveragePolicyVersion = 'retail-2026-12-v1';
/** @returns {'phone'|'laptop'|null} */
export function deviceKind(value) {
  const category = String(value || '')
    .trim()
    .toLowerCase();
  if (
    ['phone', 'phones', 'smartphone', 'smartphones', 'mobile phones'].includes(
      category,
    )
  )
    return 'phone';
  if (['laptop', 'laptops', 'notebook', 'notebooks'].includes(category))
    return 'laptop';
  return null;
}
export function soldWarranty(category, condition, warrantyPeriod) {
  const kind = deviceKind(category);
  if (!kind) return null;
  const configured = /^MONTHS(3|6|12|24|36)$/.exec(
    String(warrantyPeriod || ''),
  );
  const value = configured ? Number(configured[1]) : null;
  const normalized = String(condition || '')
    .toLowerCase()
    .replace(/[ _-]/g, '');
  const months =
    kind === 'phone'
      ? Math.max(12, value || 0)
      : value ||
        (['new', 'brandnew'].includes(normalized)
          ? 12
          : ['used', 'preowned', 'refurbished'].includes(normalized)
            ? 3
            : null);
  return {
    kind,
    condition: String(condition || ''),
    months,
    policyVersion: coveragePolicyVersion,
  };
}
