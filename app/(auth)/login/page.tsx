import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Log in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const { callbackUrl } = await searchParams;
  return (
    <>
      <h1 className="text-[32px] tracking-[-0.015em]">Log in</h1>
      <p className="mt-2 mb-6 text-[15px] leading-relaxed text-ink-3">Log in to see your shelf and rate books.</p>
      <AuthForm mode="login" redirectTo={callbackUrl} />
    </>
  );
}
