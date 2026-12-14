import "server-only";
import type { Json } from "@/lib/database.types";
import type { PaddleConfig } from "@/lib/env";
import type { AdminClient } from "@/lib/supabase/admin";
import { parsePaddleEvent, verifyPaddleSignature } from "./paddle";

export type WebhookOutcome = { status: number; body: Record<string, unknown> };

/**
 * Handles one Paddle webhook delivery.
 *
 *  1. verify the signature over the exact raw body (401 otherwise)
 *  2. parse; record the event id exactly once (redelivery is a no-op)
 *  3. resolve the organization: an existing subscription with the same
 *     provider id, else a server-signed reference from the checkout
 *  4. apply the state; older events never overwrite newer ones
 *
 * 2xx tells Paddle to stop retrying; 5xx asks it to retry later.
 */
export async function handlePaddleWebhook(
  rawBody: string,
  signatureHeader: string | null,
  config: PaddleConfig,
  admin: AdminClient,
  now?: number,
): Promise<WebhookOutcome> {
  if (!verifyPaddleSignature(rawBody, signatureHeader, config.webhookSecret, { now })) {
    return { status: 401, body: { error: "invalid signature" } };
  }

  const event = parsePaddleEvent(rawBody, config.prices);
  if (event.kind === "invalid") {
    console.error(`[paddle] rejected webhook: ${event.reason}`);
    return { status: 400, body: { error: event.reason } };
  }

  const payload = JSON.parse(rawBody) as Json;

  if (event.kind === "ignored") {
    const { error } = await admin.rpc("apply_subscription_event", {
      p_event_id: event.eventId,
      p_event_type: event.eventType,
      p_occurred_at: event.occurredAt,
      p_payload: payload,
    });
    if (error) return { status: 500, body: { error: "could not record event" } };
    return { status: 200, body: { received: true, applied: false } };
  }

  // Resolve the organization.
  let organizationId: string | null = null;
  const existing = await admin
    .from("subscriptions")
    .select("organization_id")
    .eq("provider_subscription_id", event.subscriptionId)
    .maybeSingle();
  if (existing.error) return { status: 500, body: { error: "lookup failed" } };
  organizationId = existing.data?.organization_id ?? event.verifiedOrganizationId;

  if (organizationId && !existing.data) {
    const org = await admin.from("organizations").select("id").eq("id", organizationId).maybeSingle();
    if (org.error) return { status: 500, body: { error: "lookup failed" } };
    if (!org.data) organizationId = null;
  }

  if (!organizationId || !event.plan) {
    // Recorded for audit, but no workspace is changed.
    console.error(
      `[paddle] event ${event.eventId} (${event.eventType}) not applied: ${!organizationId ? "no verified organization" : "unknown price"}`,
    );
    const { error } = await admin.rpc("apply_subscription_event", {
      p_event_id: event.eventId,
      p_event_type: event.eventType,
      p_occurred_at: event.occurredAt,
      p_payload: payload,
    });
    if (error) return { status: 500, body: { error: "could not record event" } };
    return { status: 200, body: { received: true, applied: false } };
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
    console.error(`[paddle] could not apply event ${event.eventId}: ${error.message}`);
    return { status: 500, body: { error: "could not apply event" } };
  }
  return { status: 200, body: { received: true, applied: fresh === true, duplicate: fresh === false } };
}
