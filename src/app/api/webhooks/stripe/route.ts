import { handleStripeWebhook } from "@/lib/billing/webhook";
import { stripeConfig } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/** Stripe webhook endpoint. Disabled (503) until billing is configured. */
export async function POST(request: Request) {
  const config = stripeConfig();
  if (!config) {
    return Response.json({ error: "billing is not configured" }, { status: 503 });
  }
  // The signature covers the exact bytes, so read the raw body (never re-serialise).
  const rawBody = await request.text();
  if (rawBody.length > 1_000_000) {
    return Response.json({ error: "payload too large" }, { status: 413 });
  }
  const outcome = await handleStripeWebhook(rawBody, request.headers.get("stripe-signature"), config, createAdminClient());
  return Response.json(outcome.body, { status: outcome.status, headers: { "Cache-Control": "no-store" } });
}
