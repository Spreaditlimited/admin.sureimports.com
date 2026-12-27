export type BrevoRelayEnvironment = Readonly<Record<string, string | undefined>>;
export class BrevoTransportError extends Error { readonly code: string; constructor(code: string); }
export function assertBrevoRelayConfig(env?: BrevoRelayEnvironment): { url: string; token: string };
export function isBrevoRelayConfigured(env?: BrevoRelayEnvironment): boolean;
export function brevoFetch(input: string | URL, init?: RequestInit, options?: { env?: BrevoRelayEnvironment; request?: typeof fetch }): Promise<Response>;
