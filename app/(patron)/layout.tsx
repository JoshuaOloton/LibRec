import { SiteShell } from "@/components/site-shell";

export default function PatronLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
