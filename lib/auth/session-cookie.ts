// Cookies are shared across localhost ports. Keep local admin sign-in separate
// from the customer app; production retains its existing host-only cookie.
export function adminSessionCookieName(environment = process.env.NODE_ENV) {
  return environment === 'development' ? 'si_admin_session' : 'token';
}
export const ADMIN_SESSION_COOKIE = adminSessionCookieName();
