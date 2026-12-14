"use client";

import { useState, useTransition } from "react";
import Script from "next/script";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlanId } from "@/lib/domain/plans";
import { billingPortalAction } from "./actions";

type PaddleGlobal = {
  Environment: { set: (env: "sandbox") => void };
  Initialize: (options: { token: string }) => void;
  Checkout: {
    open: (options: {
      items: { priceId: string; quantity: number }[];
      customer?: { email: string };
      customData: Record<string, string>;
    }) => void;
  };
};

export type CheckoutConfig = {
  environment: "sandbox" | "production";
  clientToken: string;
  prices: Record<PlanId, string>;
  organizationId: string;
  /** Server-issued HMAC; the webhook ignores checkouts without a valid one. */
  organizationSig: string;
  email: string;
};

/**
 * Opens Paddle's hosted checkout. Paying here does NOT change the plan by
 * itself: the plan changes only when Paddle's signed webhook arrives.
 */
export function CheckoutButtons({ config, plans }: { config: CheckoutConfig; plans: { id: PlanId; name: string; price: number }[] }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const init = () => {
    const paddle = (window as unknown as { Paddle?: PaddleGlobal }).Paddle;
    if (!paddle) return setFailed(true);
    if (config.environment === "sandbox") paddle.Environment.set("sandbox");
    paddle.Initialize({ token: config.clientToken });
    setReady(true);
  };

  const open = (plan: PlanId) => {
    const paddle = (window as unknown as { Paddle?: PaddleGlobal }).Paddle;
    paddle?.Checkout.open({
      items: [{ priceId: config.prices[plan], quantity: 1 }],
      customer: { email: config.email },
      customData: { organization_id: config.organizationId, organization_sig: config.organizationSig },
    });
  };

  return (
    <div className="space-y-2">
      <Script src="https://cdn.paddle.com/paddle/v2/paddle.js" strategy="afterInteractive" onReady={init} onError={() => setFailed(true)} />
      <div className="flex flex-wrap gap-2">
        {plans.map((p) => (
          <Button key={p.id} variant="outline" disabled={!ready} onClick={() => open(p.id)}>
            Subscribe to {p.name} · ${p.price}/mo
          </Button>
        ))}
      </div>
      {failed ? <p role="alert" className="text-xs text-destructive">The checkout could not be loaded. Check your connection or ad blocker and reload.</p> : null}
      <p className="text-xs text-muted-foreground">After payment, your plan updates here once the payment provider confirms it. This can take a minute.</p>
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
            else setError(result?.error ?? "Something went wrong. Please try again.");
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <ExternalLink aria-hidden />} Manage billing
      </Button>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
