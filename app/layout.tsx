import type { Metadata } from "next";
import { Inter, Literata } from "next/font/google";
import { ThemeScript } from "@/components/theme-script";
import "./globals.css";

const literata = Literata({
  variable: "--font-literata",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "LibRec", template: "%s · LibRec" },
  description: "Book recommendations for the library, with a reason for every pick.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script changes the class on <html> before React hydrates, hence suppressHydrationWarning.
    <html lang="en" className={`${literata.variable} ${inter.variable}`} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      {/* The header and footer live in SiteShell (public pages) and the staff layout (sidebar). */}
      <body>{children}</body>
    </html>
  );
}
