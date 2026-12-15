"use client";

import { useState, useTransition } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlanId } from "@/lib/domain/plans";
import { billingPortalAction, startCheckoutAction } from "./actions";

const GENERIC_ERROR = "Something went wrong. Please try again.";

/**
 * Sends the owner to Stripe's hosted Checkout. Paying there does NOT change
 * the plan by itself: the plan changes only when Stripe's signed webhook arrives.
 */
export function CheckoutButtons({ plans, testMode }: { plans: { id: PlanId; name: string; price: number }[]; testMode: boolean }) {
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<PlanId | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = (plan: PlanId) => {
    setChosen(plan);
    startTransition(async () => {
      setError(null);
      const result = await startCheckoutAction(plan).catch(() => null);
      if (result?.ok) window.location.assign(result.data.url);
      else setError(result?.error ?? GENERIC_ERROR);
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {plans.map((p) => (
          <Button key={p.id} variant="outline" disabled={pending} onClick={() => start(p.id)}>
            {pending && chosen === p.id ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Subscribe to {p.name} · ${p.price}/mo
          </Button>
        ))}
      </div>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">
        You pay on Stripe&apos;s secure checkout page. Your plan updates here once Stripe confirms the payment, which can take a minute.
        {testMode ? " Test mode: no real charges are made." : ""}
      </p>
    </div>
  );
}

export function ManageBillingButton() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await billingPortalAction().catch(() => null);
            if (result?.ok) window.location.assign(result.data.url);
            else setError(result?.error ?? GENERIC_ERROR);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <ExternalLink aria-hidden />} Manage billing
      </Button>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
