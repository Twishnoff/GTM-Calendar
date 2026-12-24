// Sign in with Google (https://developers.google.com/identity/openid-connect/openid-connect).
// Only accounts in your Google Workspace (GOOGLE_HOSTED_DOMAIN) get in.

export const OAUTH_COOKIE = "gtm_cal_oauth";
export const hostedDomain = () => process.env.GOOGLE_HOSTED_DOMAIN || "";

export function googleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID, clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function authUrl(o: { clientId: string; redirectUri: string; state: string; nonce: string; domain: string }): string {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: o.clientId, redirect_uri: o.redirectUri, response_type: "code", scope: "openid email profile",
    state: o.state, nonce: o.nonce, prompt: "select_account",
    hd: o.domain, // only tidies Google's account picker; checkClaims is what enforces it
  }).toString();
  return u.href;
}

/** Swap the one-time code for an ID token and return its claims. The token comes straight from Google over HTTPS
 *  using our client secret, so its signature doesn't need checking. Never pass a token from the browser in here. */
export async function exchangeCode(code: string, redirectUri: string, cfg: { clientId: string; clientSecret: string }): Promise<unknown> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    cache: "no-store",
    body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Google token exchange: HTTP ${res.status}`);
  const idToken = (await res.json()).id_token;
  if (typeof idToken !== "string") throw new Error("Google token exchange: no ID token");
  return JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"));
}

/** The person signing in; "domain" for a Google account outside our Workspace; null for anything else that's wrong. */
export function checkClaims(claims: unknown, want: { clientId: string; nonce: string; domain: string }, now = Date.now()): { name: string; email: string } | "domain" | null {
  if (!claims || typeof claims !== "object") return null;
  const c = claims as Record<string, unknown>;
  if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") return null;
  if (c.aud !== want.clientId || !want.nonce || c.nonce !== want.nonce) return null;
  if (typeof c.exp !== "number" || c.exp * 1000 <= now) return null;
  // `hd` is the Workspace the account belongs to. An email that merely ends in our domain proves nothing.
  if (c.hd !== want.domain) return "domain";
  if (typeof c.email !== "string" || !c.email || (c.email_verified !== true && c.email_verified !== "true")) return null;
  const name = typeof c.name === "string" ? c.name.trim().slice(0, 60) : "";
  return { name: name || c.email, email: c.email };
}
