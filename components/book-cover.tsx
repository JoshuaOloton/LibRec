"use client";

import Image from "next/image";
import { useState } from "react";
import { coverColours } from "@/lib/cover";
import { cn } from "@/lib/utils";

/** Keep in step with images.remotePatterns in next.config.ts. */
function isOptimisable(url: string) {
  try {
    return new URL(url).hostname === "images.gr-assets.com";
  } catch {
    return false;
  }
}

type Props = {
  title: string;
  author: string;
  /** Primary genre; picks the fallback tone. */
  genre?: string;
  coverUrl?: string | null;
  priority?: boolean;
  /** Sizes hint for next/image, matching the layout slot the cover sits in. */
  sizes?: string;
  /** 2:3 by default; the shelf's pick cards use 3:4. */
  aspect?: "2/3" | "3/4";
  /** "card" adds the soft drop shadow; "flat" for small thumbnails in lists. */
  shadow?: "card" | "lift" | "none";
  className?: string;
};

const shadows = {
  card: "shadow-[0_1px_2px_rgba(22,33,58,.12),0_8px_20px_rgba(22,33,58,.10)]",
  lift: "shadow-[0_2px_4px_rgba(22,33,58,.12),0_24px_48px_rgba(22,33,58,.16)]",
  none: "",
};

/**
 * Book cover. Shows the real image when there is one; otherwise (no URL, or the image fails to load) the design's
 * coloured block with a short rule, the title in Literata and the author in small capitals. Text sizes scale with the
 * cover's width (container query units), so one component serves thumbnails and the large Book page cover.
 */
export function BookCover({
  title,
  author,
  genre,
  coverUrl,
  priority = false,
  sizes = "(min-width: 1024px) 180px, 45vw",
  aspect = "2/3",
  shadow = "card",
  className,
}: Props) {
  const [failed, setFailed] = useState(false);
  const showImage = !!coverUrl && !failed;

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-[6px] bg-line",
        aspect === "2/3" ? "aspect-[2/3]" : "aspect-[3/4]",
        shadows[shadow],
        className,
      )}
    >
      {showImage ? (
        <Image
          src={coverUrl}
          alt={`Cover of ${title}`}
          fill
          sizes={sizes}
          priority={priority}
          className="object-cover"
          // next/image only optimises configured hosts; admin-entered cover links may be anywhere.
          unoptimized={!isOptimisable(coverUrl)}
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          role="img"
          aria-label={`Cover of ${title} by ${author}`}
          className="@container flex h-full flex-col justify-between p-[9%]"
          style={coverColours(genre ?? title)}
        >
          <span aria-hidden className="block h-[clamp(2px,1.6cqw,4px)] w-[17%] bg-current opacity-60" />
          <span className="line-clamp-5 font-serif text-[clamp(0.6rem,10cqw,2.125rem)] leading-[1.12] font-semibold">
            {title}
          </span>
          <span className="line-clamp-2 text-[clamp(0.45rem,5.8cqw,0.75rem)] font-medium tracking-[0.06em] uppercase opacity-85">
            {author}
          </span>
        </div>
      )}
    </div>
  );
}
