// Signed login cookie (a JWT). Works in the proxy and in route handlers.
import { jwtVerify, SignJWT } from "jose";

export const COOKIE = "gtm_cal_session";
/** Seconds a login lasts. It isn't renewed by visits, so someone who leaves the company loses access within a week. */
export const MAX_AGE = 60 * 60 * 24 * 7;

export type User = { name: string; email: string };

export const hasSecret = () => (process.env.SESSION_SECRET ?? "").length >= 32;

function key() {
  if (!hasSecret()) throw new Error("SESSION_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(process.env.SESSION_SECRET);
}

export async function sign(user: User, now = Date.now()): Promise<string> {
  return new SignJWT({ name: user.name, email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime(Math.floor(now / 1000) + MAX_AGE)
    .sign(key());
}

/** Who the cookie belongs to, or null when it's missing, altered or expired. */
export async function verify(cookie: string | undefined, now = Date.now()): Promise<User | null> {
  if (!cookie || !hasSecret()) return null;
  try {
    const { payload: p } = await jwtVerify(cookie, key(), { algorithms: ["HS256"], requiredClaims: ["exp"], currentDate: new Date(now) });
    return typeof p.name === "string" && typeof p.email === "string" ? { name: p.name, email: p.email } : null;
  } catch {
    return null;
  }
}
