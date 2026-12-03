# LibRec: UI & Style Guide

This guide follows the screen redesign in `librec-handoff/` (DECISIONS 2026-12-03), which replaced the first style
guide. The design files in `librec-handoff/design/*.dc.html` are the visual reference for every screen; this page
records the rules that apply across them.

## Colour tokens

All colours come from CSS variables, never hard-coded hex values in components.

- `app/styles/tokens.css` (copied from `librec-handoff/styles/tokens.css`) defines the palette for light and dark.
- `app/globals.css` adds a few fixed tokens (amber, the navy-panel text colours, the eight cover tones) and exposes
  every token to Tailwind under the same name: `bg-surface`, `text-muted`, `border-line`, `bg-accent-fill` …

| Token | Use |
|---|---|
| `--bg`, `--surface`, `--surface-2`, `--hover`, `--track` | Page, cards and panels, table headers, hover, segmented-control track |
| `--ink`, `--ink-2`, `--ink-3`, `--muted` | Text, from strongest to quietest |
| `--line`, `--line-2`, `--line-3`, `--dash` | Card borders, input borders, row dividers, dashed empty states |
| `--accent` | Links and accent text (lighter in dark mode, so it stays readable) |
| `--accent-fill` | Primary button fill, always with white text (the same green in both themes) |
| `--tint`, `--soft`, `--on-soft` | The reason note's background, pills and badges, and their text |
| `--panel` | Navy panels: Top pick, the "Every pick tells you why" band, the staff sidebar |
| `--sel`, `--on-sel` | Selected segment or filter |
| `--soon-bg`/`--soon`, `--late-bg`/`--late` | Due soon and Overdue labels, errors |
| `--amber` | Top pick badge, Borrow on the navy panel, stars. Text on amber is always `--on-amber` (dark) |

## Dark mode

- Dark mode is the `dark` class on `<html>`. It follows the device setting until the reader chooses.
- The toggle sits in the header, or at the foot of the staff sidebar. The choice is kept in `localStorage`
  (`librec-theme`).
- `components/theme-script.tsx` sets the class before the first paint, so the page never flashes the wrong theme.
- Check every screen in both themes. Tailwind's `dark:` variant follows the class.

## Typography

- **Literata** (500–700) for headings, the logo and figures in tiles.
- **Inter** (400–700) for body text, UI and forms. Both are loaded with `next/font`.
- Page titles are 40px on desktop (Home hero 56px), section headings 22–32px, body 15–17px, and small labels 12–13px.
- Group labels such as "Academic" and "Fiction & general reading" use the small uppercase `.eyebrow` style. Elsewhere,
  use sentence case.

## The reason note (NFR1)

Every suggestion shows why it was picked, wherever it appears: Your shelf, More like this, and the hero example. The
note is a tinted strip (`--tint` background, `--on-soft` text) with an info icon, from `components/reason-slip.tsx`:

- `note`: icon and text. Used on pick cards.
- `compact`: text only. Used on book cards (More like this) and the phone swipe row.
- `panel`: mint on navy. Used on the Top pick.

Wording, in `lib/reason.ts` (which is also the text stored in `RecommendationLog.reason`):

- "Because you rated *{title}*"
- "Similar to *{title}*, which you borrowed"
- "Readers with similar taste rated this {x}★", plus an optional second line: "Readers with similar taste also rated
  this {x}★"
- "Matches your interest in {subject}"
- More like this: "Similar to *{title}*"

## Shared parts

- **Header** (`topbar`): sticky, with the logo, Catalogue / Your shelf / My loans, the theme toggle, and either the
  avatar (which opens the account menu with Log out) or Log in / Sign up. At ≤760px the links collapse behind a
  **Menu** button.
- **Buttons** (`.btn`): 44px tall with a 10px radius.
  - Variants: `primary` (green fill), `secondary` (white with a border), `danger`, `light` (on navy), `amber` (Top pick).
  - Sizes: `lg` (52px) for the main action on a page, `sm` (36px) for table rows.
- **Inputs**: 44px tall, 10px radius, with a label above in 14px semibold.
- **Covers**: the real image when the book has one. Otherwise a coloured block (one of eight tones, chosen by primary
  subject) with a short rule, the title in Literata and the author in small capitals. Book cards carry a soft shadow
  and lift on hover.
- **Subject tile** (Home): a swatch in the subject's colour, square for academic and round for general reading.
- **Staff sidebar** (`side`): a navy panel with Manage books, Statistics, View public site and the theme switch.
- **Empty states**: a dashed box that says what is missing and what to do next.
- **Panels**: `.panel` (rises into view on scroll) for Statistics sections; `.form-panel` (still) for panels that hold
  controls, so nothing moves under the pointer.

## Layout

- Content is fluid up to a 1200px width (`.wrap`, 32px gutters, 18px at ≤760px).
- At ≤760px:
  - the nav collapses behind Menu;
  - the shelf's picks become a sideways swipe row;
  - wide tables scroll inside their own box, never the page.
- Test at 360px.

## Motion

`app/styles/motion.css` comes from the handoff as is, and everything in it is behind
`prefers-reduced-motion: no-preference`.

- **Page-in**: each top-level section of `main.page-main` fades up in turn.
- **Scroll reveal**: elements with `card`, `pcard`, `step`, `loan-row`, `panel`, `kpi` or `why-row` rise into view.
- **Hover**: buttons lift slightly, book covers tilt up, subject tiles rise.
- **Sticky header**: gains a shadow on scroll.
- **Hero parallax**: on Home only.
- **Page transitions**: cross-document view transitions.
- New picks fade in after Your shelf refreshes (`components/shelf-fade.tsx`).

## Accessibility floor

- Use real buttons, links and labels, and give icon-only buttons an `aria-label`.
- Focus is a visible 2px `--accent` ring with an offset.
- Touch targets are at least 44px.
- Charts carry a text summary (`role="img"` with a label) and a "Show the numbers" table.
- The star rating is a radio group you can use with the arrow keys.
- Stars and rating buttons stay disabled until the page has hydrated, so no tap is lost.
