import { NextResponse, after } from "next/server";
import { handleMention, verifySlack, type Mention } from "@/lib/slack";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Slack Events API endpoint. Answers Slack within its 3-second limit, then builds the idea in the background.
export async function POST(req: Request) {
  const body = await req.text();
  if (!(await verifySlack(body, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature")))) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  const j = JSON.parse(body);
  if (j.type === "url_verification") return NextResponse.json({ challenge: j.challenge });
  // Slack retries when we're slow; the first delivery is already being handled.
  if (req.headers.get("x-slack-retry-num")) return new NextResponse(null, { status: 200 });

  const ev = j.event;
  if (j.type === "event_callback" && ev?.type === "app_mention" && !ev.bot_id) {
    const botUserId: string = j.authorizations?.[0]?.user_id ?? "";
    const siteUrl = process.env.APP_URL || new URL(req.url).origin;
    const oidc = req.headers.get("x-vercel-oidc-token");
    after(() => handleMention(ev as Mention, String(j.event_id), botUserId, siteUrl, oidc));
  }
  return new NextResponse(null, { status: 200 });
}
