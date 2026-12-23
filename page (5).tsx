import { redirect } from "next/navigation";
import Calendar from "./Calendar";
import { loadActivities, loadIdeas } from "@/lib/store";
import { whoami } from "@/lib/whoami";

export const dynamic = "force-dynamic";

export default async function Page() {
  const who = await whoami();
  if (!who) redirect("/login");
  const [activities, ideas] = await Promise.all([loadActivities().catch(() => null), loadIdeas().catch(() => null)]);
  return <Calendar who={who} initial={activities ?? []} initialIdeas={ideas ?? []} loadFailed={activities === null || ideas === null} />;
}
