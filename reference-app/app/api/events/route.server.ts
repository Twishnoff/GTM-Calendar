import { NextResponse } from "next/server";
import { clean } from "@/lib/events";
import { deleteActivity, loadActivities, saveActivity } from "@/lib/store";
import { whoami } from "@/lib/whoami";

export const dynamic = "force-dynamic";

const fail = (e: unknown, status = 500) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });
const signedOut = () => fail("Sign in again.", 401); // proxy.server.ts already checks; this holds if a route ever slips past it

export async function GET() {
  if (!(await whoami())) return signedOut();
  try {
    return NextResponse.json({ activities: await loadActivities() });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const who = await whoami();
  if (!who) return signedOut();
  const a = clean(await req.json().catch(() => null));
  if (typeof a === "string") return fail(a, 400);
  try {
    return NextResponse.json({ activities: await saveActivity(a, who) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const who = await whoami();
  if (!who) return signedOut();
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return fail("Missing id.", 400);
  try {
    return NextResponse.json({ activities: await deleteActivity(id, who) });
  } catch (e) {
    return fail(e);
  }
}
