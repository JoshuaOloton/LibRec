"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requirePatron } from "@/server/services/auth";
import { GENRE_COOKIE, GENRE_COOKIE_MAX_AGE } from "@/lib/onboarding";
import { validGenres } from "@/server/services/recommendations";

/** Save the picked genres and go straight to Your shelf (TC15). Picks are checked against the catalogue's genres. */
export async function saveGenresAction(formData: FormData) {
  await requirePatron("/onboarding");

  const genres = await validGenres(formData.getAll("genre").map(String));
  if (genres.length === 0) redirect("/onboarding");

  (await cookies()).set(GENRE_COOKIE, genres.join(","), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: GENRE_COOKIE_MAX_AGE,
  });
  redirect("/recommendations");
}
