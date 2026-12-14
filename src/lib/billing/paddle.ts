import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isPlanId, type PlanId } from "@/lib/domain/plans";
import { quoteTokenSecret, type PaddleConfig } from "@/lib/env";

/**
 * Paddle Billing integration boundary: webhook signature verification, event
 * parsing, and the signed organization reference attached to a checkout.
 *
 * Subscription state in our database changes ONLY through a webhook whose
 * signature has been verified here. Nothing in the browser can grant a plan.
 */

// --- Webhook signature -------------------------------------------------------

/**
 * Verifies the `Paddle-Signature` header ("ts=<unix>;h1=<hex hmac>").
 * The signed payload is `${ts}:${rawBody}` with HMAC-SHA256 and the
 * notification destination's secret key. Rejects stale timestamps (replay).
 */
export function verifyPaddleSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  options: { toleranceSeconds?: number; now?: number } = {},
): boolean {
  if (!header || !secret) return false;
  const parts = new Map<string, string>();
  for (const piece of header.split(";")) {
    const index = piece.indexOf("=");
    if (index > 0) parts.set(piece.slice(0, index).trim(), piece.slice(index + 1).trim());
  }
  const ts = parts.get("ts");
  const h1 = parts.get("h1");
  if (!ts || !h1 || !/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(h1)) return false;

  const now = options.now ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? 300;
  if (Math.abs(now - Number(ts)) > tolerance) return false;

  const expected = createHmac("sha256", secret).update(`${ts}:${rawBody}`).digest();
  const provided = Buffer.from(h1, "hex");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

// --- Signed organization reference ---------------------------------------------

/**
 * Checkout custom data is set in the browser, so on its own it could name any
 * organization. We attach an HMAC so the webhook only honours references this
 * server issued (prevents attaching a subscription to someone else's workspace).
 */
export function signOrganizationRef(organizationId: string): string {
  return createHmac("sha256", quoteTokenSecret()).update(`billing-org:v1:${organizationId}`).digest("hex");
}

export function isValidOrganizationRef(organizationId: string, signature: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = Buffer.from(signOrganizationRef(organizationId), "hex");
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}

// --- Event parsing ---------------------------------------------------------------

const SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "paused", "canceled"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

const eventSchema = z.object({
  event_id: z.string().min(1).max(200),
  event_type: z.string().min(1).max(100),
  occurred_at: z.iso.datetime({ offset: true }),
  data: z.record(z.string(), z.unknown()),
});

const subscriptionDataSchema = z.object({
  id: z.string().min(1).max(200),
  customer_id: z.string().max(200).nullish(),
  status: z.enum(SUBSCRIPTION_STATUSES),
  items: z.array(z.object({ price: z.object({ id: z.string() }) })).min(1),
  current_billing_period: z.object({ ends_at: z.iso.datetime({ offset: true }) }).nullish(),
  scheduled_change: z.object({ action: z.string() }).nullish(),
  custom_data: z.record(z.string(), z.unknown()).nullish(),
});

export type ParsedPaddleEvent =
  | { kind: "invalid"; reason: string }
  | { kind: "ignored"; eventId: string; eventType: string; occurredAt: string }
  | {
      kind: "subscription";
      eventId: string;
      eventType: string;
      occurredAt: string;
      subscriptionId: string;
      customerId: string | null;
      status: SubscriptionStatus;
      plan: PlanId | null;
      currentPeriodEnd: string | null;
      cancelAtPeriodEnd: boolean;
      /** Organization named by the checkout, only if its signature is valid. */
      verifiedOrganizationId: string | null;
    };

export function planForPrice(priceId: string, prices: PaddleConfig["prices"]): PlanId | null {
  const match = Object.entries(prices).find(([, id]) => id === priceId)?.[0];
  return isPlanId(match) ? match : null;
}

export function parsePaddleEvent(rawBody: string, prices: PaddleConfig["prices"]): ParsedPaddleEvent {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return { kind: "invalid", reason: "body is not JSON" };
  }
  const event = eventSchema.safeParse(json);
  if (!event.success) return { kind: "invalid", reason: "unexpected event shape" };
  const base = { eventId: event.data.event_id, eventType: event.data.event_type, occurredAt: event.data.occurred_at };

  if (!event.data.event_type.startsWith("subscription.")) return { kind: "ignored", ...base };

  const data = subscriptionDataSchema.safeParse(event.data.data);
  if (!data.success) return { kind: "invalid", reason: "unexpected subscription shape" };

  const custom = data.data.custom_data ?? {};
  const orgId = typeof custom.organization_id === "string" ? custom.organization_id : null;
  const orgSig = typeof custom.organization_sig === "string" ? custom.organization_sig : null;
  const verifiedOrganizationId =
    orgId && orgSig && z.uuid().safeParse(orgId).success && isValidOrganizationRef(orgId, orgSig) ? orgId : null;

  return {
    kind: "subscription",
    ...base,
    subscriptionId: data.data.id,
    customerId: data.data.customer_id ?? null,
    status: data.data.status,
    plan: planForPrice(data.data.items[0].price.id, prices),
    currentPeriodEnd: data.data.current_billing_period?.ends_at ?? null,
    cancelAtPeriodEnd: data.data.scheduled_change?.action === "cancel",
    verifiedOrganizationId,
  };
}

// --- API ---------------------------------------------------------------------------

export function paddleApiBase(config: Pick<PaddleConfig, "environment">): string {
  return config.environment === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";
}

/** Creates a customer-portal session and returns its URL (manage / cancel / payment method). */
export async function createPortalSessionUrl(
  config: PaddleConfig,
  customerId: string,
  subscriptionId: string | null,
): Promise<string> {
  const response = await fetch(`${paddleApiBase(config)}/customers/${encodeURIComponent(customerId)}/portal-sessions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(subscriptionId ? { subscription_ids: [subscriptionId] } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Paddle portal session failed with status ${response.status}`);
  const body = (await response.json()) as { data?: { urls?: { general?: { overview?: string } } } };
  const url = body.data?.urls?.general?.overview;
  if (!url || !url.startsWith("https://")) throw new Error("Paddle portal session returned no URL");
  return url;
}
