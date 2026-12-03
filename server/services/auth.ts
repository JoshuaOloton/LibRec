import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { MEMBER_HOME, STAFF_HOME } from "@/lib/roles";

/** Server-side staff check. The proxy is only an optimistic first line. */
export async function requireAdmin() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect(MEMBER_HOME);
  return session.user;
}

/**
 * Server-side member check for the member-only pages (Your shelf, onboarding, My loans): signed-out visitors go to
 * log in and come back to `path`; staff go to the staff pages.
 */
export async function requirePatron(path: string) {
  const session = await auth();
  if (!session?.user) redirect(`/login?callbackUrl=${encodeURIComponent(path)}`);
  if (session.user.role === "ADMIN") redirect(STAFF_HOME);
  return session.user;
}
