/**
 * Who may open which pages. Staff (ADMIN) and members (PATRON) have separate areas: members never reach the staff
 * pages, and staff never reach the member pages or borrow and rate. The catalogue, Book pages and Home are public,
 * so staff can still view them ("View public site" in the staff sidebar).
 *
 * Pure and edge-safe: used by the proxy (auth.config.ts), the login action and the server-side page checks.
 */

export type Role = "PATRON" | "ADMIN";

export const STAFF_HOME = "/admin/books";
export const MEMBER_HOME = "/catalogue";

const MEMBER_ONLY = ["/recommendations", "/onboarding", "/loans"];

function under(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`);
}

export function isStaffPath(path: string) {
  return under(path, "/admin");
}

export function isMemberOnlyPath(path: string) {
  return MEMBER_ONLY.some((p) => under(path, p));
}

export function homeFor(role: Role | undefined) {
  return role === "ADMIN" ? STAFF_HOME : MEMBER_HOME;
}

/**
 * Where to go after logging in. Staff always land in the staff pages (or the staff page they asked for); members go
 * where they asked, unless that is a staff page.
 */
export function landingFor(role: Role | undefined, requested: string | null | undefined) {
  if (role === "ADMIN") return requested && isStaffPath(requested) ? requested : STAFF_HOME;
  if (!requested || isStaffPath(requested)) return MEMBER_HOME;
  return requested;
}
