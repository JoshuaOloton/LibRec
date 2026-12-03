import { SiteShell } from "@/components/site-shell";

/** Log in and Sign up: a white card on the page, like the other forms in the design. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteShell>
      <div className="wrap py-10 sm:py-16">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-line bg-surface p-6 sm:p-8">{children}</div>
      </div>
    </SiteShell>
  );
}
