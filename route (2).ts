import { NextResponse, type NextRequest } from "next/server";
import { checkClaims, exchangeCode, googleConfig, hostedDomain, OAUTH_COOKIE } from "@/lib/google";
import { COOKIE, hasSecret, MAX_AGE, sign } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Google sends people back here after they pick an account. */
export async function GET(req: NextRequest) {
  const base = new URL(req.url);
  const done = (path: string) => {
    const res = NextResponse.redirect(new URL(path, base), 303);
    res.cookies.set(OAUTH_COOKIE, "", { path: "/api/login", maxAge: 0 }); // each attempt works once
    return res;
  };
  const cfg = googleConfig();
  if (!cfg || !hasSecret()) return done("/login?error=setup");
  const [state, nonce] = (req.cookies.get(OAUTH_COOKIE)?.value ?? "").split(".");
  const code = base.searchParams.get("code");
  if (!state || !nonce || !code || base.searchParams.get("state") !== state) return done("/login?error=1");
  try {
    const claims = await exchangeCode(code, new URL("/api/login/callback", base).href, cfg);
    const user = checkClaims(claims, { clientId: cfg.clientId, nonce, domain: hostedDomain() });
    if (user === "domain") return done("/login?error=domain");
    if (!user) return done("/login?error=1");
    const res = done("/");
    res.cookies.set(COOKIE, await sign(user), { httpOnly: true, sameSite: "lax", secure: base.protocol === "https:", path: "/", maxAge: MAX_AGE });
    return res;
  } catch (e) {
    console.error("Google sign-in failed:", e);
    return done("/login?error=1");
  }
}
