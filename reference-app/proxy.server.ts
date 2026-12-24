import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, MAX_AGE, sign, verify } from "./lib/session";

// `npm run dev` on your own machine skips sign-in. A built or hosted app always asks for it.
const isLocal = (req: NextRequest) => process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1", "[::1]"].includes(req.nextUrl.hostname);

export async function proxy(req: NextRequest) {
  if (await verify(req.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (isLocal(req)) {
    const value = await sign({ name: "Local", email: "local@localhost" });
    const headers = new Headers(req.headers);
    headers.set("cookie", `${req.headers.get("cookie") ? req.headers.get("cookie") + "; " : ""}${COOKIE}=${value}`);
    const res = NextResponse.next({ request: { headers } });
    res.cookies.set(COOKIE, value, { httpOnly: true, sameSite: "lax", path: "/", maxAge: MAX_AGE });
    return res;
  }
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!login|api/login|api/slack|_next|favicon.ico).*)"] };
