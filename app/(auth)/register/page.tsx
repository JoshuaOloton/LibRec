import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Create your account" };

export default async function Page({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const { callbackUrl } = await searchParams;
  return (
    <>
      <h1 className="text-[32px] tracking-[-0.015em]">Create your account</h1>
      <p className="mt-2 mb-6 text-[15px] leading-relaxed text-ink-3">Rate or borrow a few books and LibRec will start suggesting more, with a reason for each.</p>
      <AuthForm mode="register" redirectTo={callbackUrl} />
    </>
  );
}
