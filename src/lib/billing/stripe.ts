import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isPlanId, type PlanId } from "@/lib/domain/plans";
import type { StripeConfig } from "@/lib/env";

/**
 * Stripe Billing integration boundary: webhook signature verification, event
 * parsing, and the two API calls we make (Checkout session, portal session).
 *
 * Subscription state in our database changes ONLY through a webhook whose
 * signature has been verified here. Returning from Checkout grants nothing.
 */

// --- Webhook signature -------------------------------------------------------

/**
 * Verifies the `Stripe-Signature` header ("t=<unix>,v1=<hex hmac>[,v1=…]").
 * The signed payload is `${t}.${rawBody}` with HMAC-SHA256 and the endpoint's
 * signing secret. Several v1 values may be present while a secret is being
 * rolled; one match is enough. Rejects stale timestamps (replay).
 */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  options: { toleranceSeconds?: number; now?: number } = {},
): boolean {
  if (!header || !secret) return false;
  let timestamp: string | null = null;
  const candidates: string[] = [];
  for (const piece of header.split(",")) {
    const index = piece.indexOf("=");
    if (index <= 0) continue;
    const key = piece.slice(0, index).trim();
    const value = piece.slice(index + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1") candidates.push(value);
  }
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || candidates.length === 0) return false;

  const now = options.now ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? 300;
  if (Math.abs(now - Number(timestamp)) > tolerance) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  let matched = false;
  for (const candidate of candidates.slice(0, 10)) {
    if (!/^[0-9a-f]{64}$/i.test(candidate)) continue;
    // No early exit, so timing does not reveal which candidate matched.
    if (timingSafeEqual(Buffer.from(candidate, "hex"), expected)) matched = true;
  }
  return matched;
}

// --- Event parsing ---------------------------------------------------------------

/** Statuses we store. Stripe's `incomplete*` are never stored (see below). */
const STORED_STATUSES = ["trialing", "active", "past_due", "paused", "canceled", "unpaid"] as const;
export type SubscriptionStatus = (typeof STORED_STATUSES)[number];
/** Statuses that entitle a workspace to its plan (mirrors org_effective_plan()). */
export const ENTITLED_STATUSES: readonly string[] = ["trialing", "active", "past_due"];

const STRIPE_STATUSES = [...STORED_STATUSES, "incomplete", "incomplete_expired"] as const;

const eventSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  created: z.number().int().positive().max(99_999_999_999),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});

const unixSeconds = z.number().int().positive().max(99_999_999_999);

const subscriptionSchema = z.object({
  id: z.string().min(1).max(200),
  customer: z.union([z.string().max(200), z.object({ id: z.string().max(200) })]).nullish(),
  status: z.enum(STRIPE_STATUSES),
  items: z.object({
    data: z.array(z.object({ price: z.object({ id: z.string() }), current_period_end: unixSeconds.nullish() })).min(1),
  }),
  // Top-level on older API versions, per item on newer ones.
  current_period_end: unixSeconds.nullish(),
  cancel_at_period_end: z.boolean().nullish(),
  cancel_at: unixSeconds.nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
});

export type ParsedStripeEvent =
  | { kind: "invalid"; reason: string }
  | { kind: "ignored"; eventId: string; eventType: string; occurredAt: string }
  | {
      kind: "subscription";
      eventId: string;
      eventType: string;
      occurredAt: string;
      subscriptionId: string;
      customerId: string | null;
      /**
       * null while the first payment has not completed (`incomplete`) or never
       * did (`incomplete_expired`): such a subscription never granted anything
       * and must not replace a workspace's early access.
       */
      status: SubscriptionStatus | null;
      plan: PlanId | null;
      currentPeriodEnd: string | null;
      cancelAtPeriodEnd: boolean;
      /** From subscription metadata, which only our server (secret key) writes. */
      organizationId: string | null;
    };

export function planForPrice(priceId: string, prices: StripeConfig["prices"]): PlanId | null {
  const match = Object.entries(prices).find(([, id]) => id === priceId)?.[0];
  return isPlanId(match) ? match : null;
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export function parseStripeEvent(rawBody: string, prices: StripeConfig["prices"]): ParsedStripeEvent {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return { kind: "invalid", reason: "body is not JSON" };
  }
  const event = eventSchema.safeParse(json);
  if (!event.success) return { kind: "invalid", reason: "unexpected event shape" };
  const base = { eventId: event.data.id, eventType: event.data.type, occurredAt: iso(event.data.created) };

  if (!event.data.type.startsWith("customer.subscription.")) return { kind: "ignored", ...base };

  const parsed = subscriptionSchema.safeParse(event.data.data.object);
  if (!parsed.success) return { kind: "invalid", reason: "unexpected subscription shape" };
  const sub = parsed.data;

  const orgId = sub.metadata?.organization_id;
  const organizationId = typeof orgId === "string" && z.uuid().safeParse(orgId).success ? orgId : null;
  const periodEnd = sub.current_period_end ?? sub.items.data[0].current_period_end ?? null;
  const stored = (STORED_STATUSES as readonly string[]).includes(sub.status);

  return {
    kind: "subscription",
    ...base,
    subscriptionId: sub.id,
    customerId: typeof sub.customer === "string" ? sub.customer : (sub.customer?.id ?? null),
    status: stored ? (sub.status as SubscriptionStatus) : null,
    plan: planForPrice(sub.items.data[0].price.id, prices),
    currentPeriodEnd: periodEnd === null ? null : iso(periodEnd),
    cancelAtPeriodEnd: sub.cancel_at_period_end === true || typeof sub.cancel_at === "number",
    organizationId,
  };
}

// --- API ---------------------------------------------------------------------------

const API_BASE = "https://api.stripe.com/v1";

async function postForm(
  config: Pick<StripeConfig, "secretKey">,
  path: string,
  fields: Record<string, string>,
  fetchImpl: typeof fetch,
  what: string,
): Promise<string> {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.secretKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: { code?: string; type?: string; message?: string } } | null;
    // Stripe's own explanation, for the server log only. Never the request, which carries the key.
    const code = detail?.error?.code ?? detail?.error?.type;
    const message = typeof detail?.error?.message === "string" ? detail.error.message.slice(0, 400) : "";
    throw new Error(`Stripe ${what} failed with status ${response.status}${code ? ` (${String(code).slice(0, 80)})` : ""}${message ? `: ${message}` : ""}`);
  }
  const body = (await response.json().catch(() => null)) as { url?: unknown } | null;
  const url = body?.url;
  if (typeof url !== "string" || !url.startsWith("https://")) throw new Error(`Stripe ${what} returned no URL`);
  return url;
}

export type CheckoutRequest = {
  priceId: string;
  organizationId: string;
  /** Existing Stripe customer of this workspace (re-subscribing), if any. */
  customerId: string | null;
  email: string;
  successUrl: string;
  cancelUrl: string;
};

/**
 * Creates a hosted Checkout session for a monthly subscription and returns its
 * URL. The workspace id is written to the subscription's metadata here, on the
 * server, so the webhook can trust it: the browser never supplies it.
 */
export function createCheckoutSessionUrl(config: StripeConfig, request: CheckoutRequest, fetchImpl: typeof fetch = fetch): Promise<string> {
  const fields: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": request.priceId,
    "line_items[0][quantity]": "1",
    client_reference_id: request.organizationId,
    "metadata[organization_id]": request.organizationId,
    "subscription_data[metadata][organization_id]": request.organizationId,
    success_url: request.successUrl,
    cancel_url: request.cancelUrl,
  };
  if (request.customerId) fields.customer = request.customerId;
  else if (request.email) fields.customer_email = request.email;
  return postForm(config, "/checkout/sessions", fields, fetchImpl, "checkout session");
}

/** Creates a customer-portal session (payment method, invoices, change or cancel plan). */
export function createPortalSessionUrl(config: StripeConfig, customerId: string, returnUrl: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  return postForm(config, "/billing_portal/sessions", { customer: customerId, return_url: returnUrl }, fetchImpl, "portal session");
}
