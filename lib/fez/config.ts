import { createHash } from "node:crypto";
export type FezEnvironment = "sandbox" | "production";
export const fezBaseUrls = {
  sandbox: "https://apisandbox.fezdelivery.co/v1",
  production: "https://api.fezdelivery.co/v1",
} as const;
export const fezCredentialKeys = [
  "FEZ_USER_ID",
  "FEZ_PASSWORD",
  "FEZ_ORG_SECRET_KEY",
] as const;
export const fezHubKeys = [
  "FEZ_RETURN_CONTACT_NAME",
  "FEZ_RETURN_CONTACT_PHONE",
  "FEZ_RETURN_CONTACT_EMAIL",
  "FEZ_RETURN_ADDRESS",
  "FEZ_RETURN_CITY",
  "FEZ_RETURN_STATE",
] as const;
export class FezConfigurationError extends Error {}

export function fezConfiguration(source: NodeJS.ProcessEnv = process.env) {
  const mode = source.FEZ_ENVIRONMENT || "sandbox";
  if (mode !== "sandbox" && mode !== "production")
    throw new FezConfigurationError(
      "FEZ_ENVIRONMENT must be sandbox or production.",
    );
  const baseUrl = (source.FEZ_BASE_URL || fezBaseUrls[mode]).replace(
    /\/+$/,
    "",
  );
  if (baseUrl !== fezBaseUrls[mode])
    throw new FezConfigurationError(
      "FEZ_BASE_URL must match the selected official Fez environment.",
    );
  for (const key of [
    "WARRANTY_FEZ_BOOKING_ENABLED",
    "FEZ_WEBHOOK_ENABLED",
    "FEZ_DELIVERIES_ENABLED",
    "FEZ_DELIVERY_BOOKING_ENABLED",
    "FEZ_DELIVERY_EMAILS_ENABLED",
  ])
    if (source[key] && !["0", "1"].includes(source[key]!))
      throw new FezConfigurationError(`${key} must be 0 or 1.`);
  return {
    environment: mode as FezEnvironment,
    baseUrl,
    bookingEnabled: source.WARRANTY_FEZ_BOOKING_ENABLED === "1",
    webhookEnabled: source.FEZ_WEBHOOK_ENABLED === "1",
    webhookUrl:
      source.FEZ_WEBHOOK_URL || "https://www.sureimports.com/api/fez/webhook",
    missingCredentials: fezCredentialKeys.filter((key) => !source[key]?.trim()),
    missingHubDetails: fezHubKeys.filter((key) => !source[key]?.trim()),
  };
}

/** Readiness reports contain key names only, never credential values. */
export function fezReadiness(source: NodeJS.ProcessEnv = process.env) {
  const config = fezConfiguration(source);
  return {
    ...config,
    credentialsConfigured: config.missingCredentials.length === 0,
    hubConfigured: config.missingHubDetails.length === 0,
    // Credentials alone never enable a real carrier booking.
    bookingConfigurationReady:
      config.bookingEnabled &&
      !config.missingCredentials.length &&
      !config.missingHubDetails.length,
  };
}

export function fezAccountKey(source: NodeJS.ProcessEnv = process.env) {
  return createHash("sha256")
    .update(
      (source.FEZ_ENVIRONMENT || "sandbox") +
        "\0" +
        (source.FEZ_ORG_SECRET_KEY || "").trim(),
    )
    .digest("hex");
}
