export const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
export function cookieOptions(config) {
  return { httpOnly: true, secure: config.NODE_ENV === "production", sameSite: config.COOKIE_SAME_SITE, path: "/" };
}
export function oauthCookieOptions(config) {
  // Google's top-level redirect needs Lax even if the login cookie uses Strict.
  return { httpOnly: true, secure: config.NODE_ENV === "production", sameSite: "lax", path: "/auth/google" };
}
