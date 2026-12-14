import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/shared/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { getOrgContext, requireUser } from "@/lib/auth/session";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "Set up your business" };

export default function OnboardingPage() {
  return (
    <div className="flex min-h-full flex-1 flex-col items-center bg-muted/50 px-4 py-10">
      <Logo className="mb-6" />
      <div className="w-full max-w-2xl rounded-xl border border-border bg-card p-6 shadow-xs">
        <h1 className="text-lg font-semibold tracking-tight">Set up your business</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">
          These details appear on your quotes. You can change them later in Settings.
        </p>
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <OnboardingContent />
        </Suspense>
      </div>
    </div>
  );
}

async function OnboardingContent() {
  const user = await requireUser();
  if (await getOrgContext()) redirect("/dashboard");
  return <OnboardingForm defaultEmail={user.email} />;
}
