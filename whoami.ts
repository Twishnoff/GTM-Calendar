import "server-only";
import { cookies } from "next/headers";
import { COOKIE, verify } from "./session";

/** Name of the signed-in person, or "" when nobody is signed in. */
export async function whoami(): Promise<string> {
  return (await verify((await cookies()).get(COOKIE)?.value))?.name ?? "";
}
