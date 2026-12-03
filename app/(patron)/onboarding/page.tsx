import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/onboarding-form";
import { requirePatron } from "@/server/services/auth";
import { getOnboardingChoices, loadHistory } from "@/server/services/recommendations";

export const metadata: Metadata = { title: "Start your shelf" };

export default async function OnboardingPage() {
  const user = await requirePatron("/onboarding");
  // Anyone with a history already has a shelf to look at.
  if ((await loadHistory(Number(user.id))).length > 0) redirect("/recommendations");

  const { genres, academic, popular } = await getOnboardingChoices();
  return <OnboardingForm genres={genres} academic={academic} popular={popular} />;
}
