import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "Ada Okafor" -> "AO", for the account avatar. */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** "science-fiction" -> "Science fiction" (sentence case, per STYLE.md). */
export function genreLabel(genre: string) {
  const s = genre.replace(/-/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
