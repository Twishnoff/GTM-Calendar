import { NextResponse } from "next/server";
import { cleanIdea } from "@/lib/events";
import { deleteIdea, loadIdeas, submitIdea } from "@/lib/store";
import { whoami } from "@/lib/whoami";

export const dynamic = "force-dynamic";

const fail = (e: unknown, status = 500) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });
const signedOut = () => fail("Sign in again.", 401); // proxy.server.ts already checks; this holds if a route ever slips past it

export async function GET() {
  if (!(await whoami())) return signedOut();
  try {
    return NextResponse.json({ ideas: await loadIdeas() });
  } catch (e) {
    return fail(e);
  }
}

/** Save an idea. With a start date it goes onto the calendar instead and leaves the board. */
export async function POST(req: Request) {
  const who = await whoami();
  if (!who) return signedOut();
  const raw = await req.json().catch(() => null);
  const idea = cleanIdea(raw);
  if (typeof idea === "string") return fail(idea, 400);
  try {
    return NextResponse.json(await submitIdea(idea, who));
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
    return NextResponse.json({ ideas: await deleteIdea(id, who) });
  } catch (e) {
    return fail(e);
  }
}
