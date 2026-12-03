/** Number of cover tones (`--cover-N-bg` / `--cover-N-fg` in globals.css). */
export const COVER_TONES = 8;

/** Stable tone (1..8) for a seed such as the primary subject, so a subject always gets the same colour (djb2 hash). */
export function toneFor(seed: string): number {
  let h = 5381;
  for (let i = 0; i < seed.length; i++) h = ((h << 5) + h + seed.charCodeAt(i)) | 0;
  return (Math.abs(h) % COVER_TONES) + 1;
}

/** Background and text colour for a typographic cover or a subject swatch. */
export function coverColours(seed: string) {
  const n = toneFor(seed);
  return { background: `var(--cover-${n}-bg)`, color: `var(--cover-${n}-fg)` };
}
