import Link from "next/link";
import { coverColours } from "@/lib/cover";
import { genreLabel } from "@/lib/utils";

/**
 * Subject tile (Home): a swatch in the subject's cover colour and its name. Academic subjects get a square swatch,
 * fiction and general reading a round one, as in the design.
 */
export function SubjectTile({ genre, academic = false }: { genre: string; academic?: boolean }) {
  return (
    <Link href={`/catalogue?genre=${encodeURIComponent(genre)}`} className="chip">
      <span
        aria-hidden
        className={academic ? "size-3 flex-none rounded-[3px]" : "size-3 flex-none rounded-full"}
        style={{ background: coverColours(genre).background }}
      />
      {genreLabel(genre)}
    </Link>
  );
}
