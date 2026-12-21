// Appearance and interaction states come from the shared Sure Imports foundation.
// These utilities supply only control layout and spacing.
const layout =
  "inline-flex items-center justify-center border px-4 py-2 text-center leading-5";
export const adminButtons = {
  primary: "si-button si-button-default si-button-primary " + layout,
  outline: "si-button si-button-default si-button-outline " + layout,
  ghost:
    "si-button si-button-default si-button-ghost border-transparent " + layout,
  link:
    "si-button si-button-default si-button-link border-transparent underline underline-offset-4 " +
    layout,
  compact:
    "si-button si-button-sm si-button-ghost inline-flex items-center justify-center border border-transparent px-3 py-2 text-center leading-5",
  icon: "si-button si-button-icon si-button-ghost inline-flex items-center justify-center border border-transparent p-2",
  row: "si-button si-button-default si-button-ghost border-0",
} as const;
