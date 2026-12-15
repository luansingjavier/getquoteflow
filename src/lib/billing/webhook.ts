import "server-only";
import type { Json } from "@/lib/database.types";
import type { StripeConfig } from "@/lib/env";
import type { AdminClient } from "@/lib/supabase/admin";
import { ENTITLED_STATUSES, parseStripeEvent, verifyStripeSignature } from "./stripe";

export type WebhookOutcome = { status: number; body: Record<string, unknown> };

/**
 * Handles one Stripe webhook delivery.
 *
 *  1. verify the signature over the exact raw body (401 otherwise)
 *  2. parse; record the event id exactly once (redelivery is a no-op)
 *  3. resolve the organization: an existing subscription with the same
 *     provider id, else the workspace id our server put in the metadata
 *  4. apply the state; older events never overwrite newer ones
 *
 * 2xx tells Stripe to stop retrying; 5xx asks it to retry later.
 */
export async function handleStripeWebhook(
  rawBody: string,
  signatureHeader: string | null,
  config: StripeConfig,
  admin: AdminClient,
  now?: number,
): Promise<WebhookOutcome> {
  if (!verifyStripeSignature(rawBody, signatureHeader, config.webhookSecret, { now })) {
    return { status: 401, body: { error: "invalid signature" } };
  }

  const event = parseStripeEvent(rawBody, config.prices);
  if (event.kind === "invalid") {
    console.error(`[stripe] rejected webhook: ${event.reason}`);
    return { status: 400, body: { error: event.reason } };
  }

  const payload = JSON.parse(rawBody) as Json;

  /** Records the event for audit and idempotency without touching any workspace. */
  const recordOnly = async (reason?: string): Promise<WebhookOutcome> => {
    if (reason) console.error(`[stripe] event ${event.eventId} (${event.eventType}) not applied: ${reason}`);
    const { error } = await admin.rpc("apply_subscription_event", {
      p_event_id: event.eventId,
      p_event_type: event.eventType,
      p_occurred_at: event.occurredAt,
      p_payload: payload,
    });
    if (error) return { status: 500, body: { error: "could not record event" } };
    return { status: 200, body: { received: true, applied: false } };
  };

  if (event.kind === "ignored") return recordOnly();
  if (!event.status) return recordOnly("first payment not completed");

  // Resolve the organization.
  const existing = await admin
    .from("subscriptions")
    .select("organization_id")
    .eq("provider_subscription_id", event.subscriptionId)
    .maybeSingle();
  if (existing.error) return { status: 500, body: { error: "lookup failed" } };
  let organizationId = existing.data?.organization_id ?? event.organizationId;

  if (organizationId && !existing.data) {
    const org = await admin.from("organizations").select("id").eq("id", organizationId).maybeSingle();
    if (org.error) return { status: 500, body: { error: "lookup failed" } };
    if (!org.data) organizationId = null;
  }

  if (!organizationId) return recordOnly("no known workspace");
  if (!event.plan) return recordOnly("unknown price");

  // A workspace holds one subscription row. An event that ends a *different*,
  // older subscription must not switch off the live one that replaced it.
  if (!existing.data && !ENTITLED_STATUSES.includes(event.status)) {
    const current = await admin
      .from("subscriptions")
      .select("status, provider_subscription_id")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (current.error) return { status: 500, body: { error: "lookup failed" } };
    if (current.data && current.data.provider_subscription_id !== event.subscriptionId && ENTITLED_STATUSES.includes(current.data.status)) {
      return recordOnly("belongs to an older subscription");
    }
  }

  const { data: fresh, error } = await admin.rpc("apply_subscription_event", {
    p_event_id: event.eventId,
    p_event_type: event.eventType,
    p_occurred_at: event.occurredAt,
    p_payload: payload,
    p_org: organizationId,
    p_provider_customer_id: event.customerId as string,
    p_provider_subscription_id: event.subscriptionId,
    p_plan: event.plan,
    p_status: event.status,
    p_current_period_end: event.currentPeriodEnd as string,
    p_cancel_at_period_end: event.cancelAtPeriodEnd,
  });
  if (error) {
    console.error(`[stripe] could not apply event ${event.eventId}: ${error.message}`);
    return { status: 500, body: { error: "could not apply event" } };
  }
  return { status: 200, body: { received: true, applied: fresh === true, duplicate: fresh === false } };
}
