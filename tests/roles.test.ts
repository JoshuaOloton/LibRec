import { describe, expect, it } from "vitest";
import { homeFor, isMemberOnlyPath, isStaffPath, landingFor, MEMBER_HOME, STAFF_HOME } from "@/lib/roles";

describe("role areas", () => {
  it("knows the staff pages", () => {
    expect(isStaffPath("/admin")).toBe(true);
    expect(isStaffPath("/admin/books?edit=3")).toBe(true);
    expect(isStaffPath("/administrator")).toBe(false);
    expect(isStaffPath("/catalogue")).toBe(false);
  });

  it("knows the member-only pages, and leaves the public ones out", () => {
    for (const p of ["/recommendations", "/onboarding", "/loans", "/loans?x=1"]) expect(isMemberOnlyPath(p)).toBe(true);
    for (const p of ["/", "/catalogue", "/book/12", "/loansharks"]) expect(isMemberOnlyPath(p)).toBe(false);
  });

  it("gives each role its home", () => {
    expect(homeFor("ADMIN")).toBe(STAFF_HOME);
    expect(homeFor("PATRON")).toBe(MEMBER_HOME);
  });
});

describe("landingFor (after logging in)", () => {
  it("sends staff to the staff pages whatever they asked for, except another staff page", () => {
    expect(landingFor("ADMIN", null)).toBe(STAFF_HOME);
    expect(landingFor("ADMIN", "/catalogue")).toBe(STAFF_HOME);
    expect(landingFor("ADMIN", "/recommendations")).toBe(STAFF_HOME);
    expect(landingFor("ADMIN", "/admin/statistics")).toBe("/admin/statistics");
  });

  it("sends members where they asked, never to a staff page", () => {
    expect(landingFor("PATRON", null)).toBe(MEMBER_HOME);
    expect(landingFor("PATRON", "/loans")).toBe("/loans");
    expect(landingFor("PATRON", "/admin/books")).toBe(MEMBER_HOME);
  });
});
