import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { OnboardingForm } from "@/components/onboarding-form";
import { getOnboardingChoices, loadHistory } from "@/server/services/recommendations";

export const metadata: Metadata = { title: "Start your shelf" };

export default async function OnboardingPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=%2Fonboarding");
  // Anyone with a history already has a shelf to look at.
  if ((await loadHistory(Number(session.user.id))).length > 0) redirect("/recommendations");

  const { genres, academic, popular } = await getOnboardingChoices();
  return <OnboardingForm genres={genres} academic={academic} popular={popular} />;
}
