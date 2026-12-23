import { NextResponse } from "next/server";
import { authUrl, googleConfig, hostedDomain, OAUTH_COOKIE } from "@/lib/google";
import { COOKIE, hasSecret } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Send the browser to Google. The random values come back in ./callback, which checks them against this cookie. */
export async function GET(req: Request) {
  const base = new URL(req.url);
  const cfg = googleConfig();
  if (!cfg || !hasSecret() || !hostedDomain()) return NextResponse.redirect(new URL("/login?error=setup", base), 303);
  const state = crypto.randomUUID(), nonce = crypto.randomUUID();
  const redirectUri = new URL("/api/login/callback", base).href;
  const res = NextResponse.redirect(authUrl({ clientId: cfg.clientId, redirectUri, state, nonce, domain: hostedDomain() }), 303);
  res.cookies.set(OAUTH_COOKIE, `${state}.${nonce}`, { httpOnly: true, sameSite: "lax", secure: base.protocol === "https:", path: "/api/login", maxAge: 600 });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE);
  return res;
}
