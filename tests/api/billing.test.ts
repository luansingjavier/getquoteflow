import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createCheckoutSessionUrl, createPortalSessionUrl, parseStripeEvent, verifyStripeSignature,
} from "@/lib/billing/stripe";
import { handleStripeWebhook } from "@/lib/billing/webhook";
import { stripeConfig, type StripeConfig } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanupTenants, createTenant, type TestTenant } from "./helpers";

// No call in this file reaches Stripe: signatures are computed locally and the
// API helpers are given a fake fetch. Real checkout is not covered here.
const config: StripeConfig = {
  mode: "test",
  secretKey: "sk_test_0123456789abcdef",
  webhookSecret: "whsec_test_secret_0123456789",
  prices: { starter: "price_starter", professional: "price_professional", business: "price_business" },
};

const NOW = 1_800_000_000;
const sign = (body: string, secret = config.webhookSecret, ts = NOW) =>
  `t=${ts},v1=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;

let seq = 0;
function subscriptionEvent(overrides: {
  orgId?: string | null; price?: string; status?: string; subscriptionId?: string; created?: number;
  eventId?: string; type?: string; cancelAtPeriodEnd?: boolean; cancelAt?: number | null; periodOnItem?: boolean;
} = {}) {
  const periodEnd = 1_782_900_000;
  return JSON.stringify({
    id: overrides.eventId ?? `evt_test_${Date.now()}_${seq++}`,
    object: "event",
    type: overrides.type ?? "customer.subscription.updated",
    created: overrides.created ?? 1_780_000_000,
    data: {
      object: {
        id: overrides.subscriptionId ?? `sub_test_${Date.now()}_${seq}`,
        object: "subscription",
        customer: "cus_test_1",
        status: overrides.status ?? "active",
        cancel_at_period_end: overrides.cancelAtPeriodEnd ?? false,
        cancel_at: overrides.cancelAt ?? null,
        ...(overrides.periodOnItem ? {} : { current_period_end: periodEnd }),
        items: { data: [{ price: { id: overrides.price ?? "price_professional" }, ...(overrides.periodOnItem ? { current_period_end: periodEnd } : {}) }] },
        metadata: overrides.orgId ? { organization_id: overrides.orgId } : {},
      },
    },
  });
}

describe("verifyStripeSignature", () => {
  const body = '{"id":"evt_1"}';
  it("accepts a correctly signed body", () => {
    expect(verifyStripeSignature(body, sign(body), config.webhookSecret, { now: NOW })).toBe(true);
  });
  it("accepts when any v1 signature matches (secret rotation)", () => {
    const header = `t=${NOW},v1=${"0".repeat(64)},${sign(body).split(",")[1]},v0=ignored`;
    expect(verifyStripeSignature(body, header, config.webhookSecret, { now: NOW })).toBe(true);
  });
  it.each([
    ["a tampered body", () => verifyStripeSignature(`${body} `, sign(body), config.webhookSecret, { now: NOW })],
    ["the wrong secret", () => verifyStripeSignature(body, sign(body, "whsec_other"), config.webhookSecret, { now: NOW })],
    ["a stale timestamp (replay)", () => verifyStripeSignature(body, sign(body, config.webhookSecret, NOW - 301), config.webhookSecret, { now: NOW })],
    ["a timestamp from the future", () => verifyStripeSignature(body, sign(body, config.webhookSecret, NOW + 301), config.webhookSecret, { now: NOW })],
    ["a missing header", () => verifyStripeSignature(body, null, config.webhookSecret, { now: NOW })],
    ["a header without a timestamp", () => verifyStripeSignature(body, sign(body).split(",")[1], config.webhookSecret, { now: NOW })],
    ["only a v0 signature", () => verifyStripeSignature(body, sign(body).replace("v1=", "v0="), config.webhookSecret, { now: NOW })],
    ["a truncated signature", () => verifyStripeSignature(body, sign(body).slice(0, -2), config.webhookSecret, { now: NOW })],
    ["an empty secret", () => verifyStripeSignature(body, sign(body, ""), "", { now: NOW })],
  ])("rejects %s", (_name, run) => {
    expect(run()).toBe(false);
  });
});

describe("parseStripeEvent", () => {
  const org = "11111111-1111-4111-8111-111111111111";

  it("maps price to plan, reads the organization from metadata and the event time from `created`", () => {
    const parsed = parseStripeEvent(subscriptionEvent({ orgId: org, price: "price_business", cancelAtPeriodEnd: true, created: 1_780_000_000 }), config.prices);
    expect(parsed).toMatchObject({
      kind: "subscription", plan: "business", status: "active", organizationId: org, customerId: "cus_test_1",
      cancelAtPeriodEnd: true, occurredAt: "2026-05-28T20:26:40.000Z", currentPeriodEnd: "2026-07-01T10:00:00.000Z",
    });
  });

  it("reads the period end from the item (newer API versions) and treats cancel_at as a scheduled cancel", () => {
    const parsed = parseStripeEvent(subscriptionEvent({ periodOnItem: true, cancelAt: 1_782_900_000 }), config.prices);
    expect(parsed).toMatchObject({ kind: "subscription", currentPeriodEnd: "2026-07-01T10:00:00.000Z", cancelAtPeriodEnd: true });
  });

  it("ignores a malformed organization id, unknown prices, other event types and bad payloads", () => {
    expect(parseStripeEvent(subscriptionEvent({ orgId: "not-a-uuid" }), config.prices)).toMatchObject({ kind: "subscription", organizationId: null });
    expect(parseStripeEvent(subscriptionEvent({ price: "price_unknown" }), config.prices)).toMatchObject({ kind: "subscription", plan: null });
    expect(parseStripeEvent(JSON.stringify({ id: "evt_x", type: "invoice.paid", created: 1, data: { object: {} } }), config.prices)).toMatchObject({ kind: "ignored" });
    expect(parseStripeEvent("not json", config.prices).kind).toBe("invalid");
    expect(parseStripeEvent(subscriptionEvent({ status: "paid_forever" }), config.prices).kind).toBe("invalid");
  });
});

describe("stripeConfig", () => {
  const KEYS = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_STARTER", "STRIPE_PRICE_PROFESSIONAL", "STRIPE_PRICE_BUSINESS"] as const;
  const withEnv = (values: Partial<Record<(typeof KEYS)[number], string>>, run: () => void) => {
    const before = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, values);
    try { run(); } finally {
      for (const k of KEYS) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; }
    }
  };
  const full = { STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc", STRIPE_PRICE_STARTER: "price_1", STRIPE_PRICE_PROFESSIONAL: "price_2", STRIPE_PRICE_BUSINESS: "price_3" };

  it("is disabled unless every variable is set", () => {
    withEnv({}, () => expect(stripeConfig()).toBeNull());
    for (const missing of KEYS) withEnv({ ...full, [missing]: "" }, () => expect(stripeConfig()).toBeNull());
  });
  it("reports test or live mode from the key", () => {
    withEnv(full, () => expect(stripeConfig()).toMatchObject({ mode: "test", prices: { starter: "price_1", professional: "price_2", business: "price_3" } }));
    withEnv({ ...full, STRIPE_SECRET_KEY: "sk_live_abc" }, () => expect(stripeConfig()?.mode).toBe("live"));
    withEnv({ ...full, STRIPE_SECRET_KEY: "rk_live_abc" }, () => expect(stripeConfig()?.mode).toBe("live"));
  });
  it("is disabled for a publishable key or an unrecognised key", () => {
    withEnv({ ...full, STRIPE_SECRET_KEY: "pk_test_abc" }, () => expect(stripeConfig()).toBeNull());
    withEnv({ ...full, STRIPE_SECRET_KEY: "hello" }, () => expect(stripeConfig()).toBeNull());
  });
});

describe("Stripe API requests (fake fetch, request shape only)", () => {
  const capture = (response: unknown, status = 200) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(response), { status });
    }) as typeof fetch;
    return { calls, fetchImpl };
  };
  const org = "11111111-1111-4111-8111-111111111111";

  it("creates a subscription checkout that names the workspace on the subscription", async () => {
    const { calls, fetchImpl } = capture({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    const url = await createCheckoutSessionUrl(config, {
      priceId: "price_professional", organizationId: org, customerId: null, email: "owner@example.com",
      successUrl: "https://app.example/settings?billing=success", cancelUrl: "https://app.example/settings?billing=cancelled",
    }, fetchImpl);
    expect(url).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
    expect(calls[0].url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${config.secretKey}`);
    const form = new URLSearchParams(String(calls[0].init.body));
    expect(Object.fromEntries(form)).toMatchObject({
      mode: "subscription", "line_items[0][price]": "price_professional", "line_items[0][quantity]": "1",
      client_reference_id: org, "subscription_data[metadata][organization_id]": org, customer_email: "owner@example.com",
    });
    expect(form.has("customer")).toBe(false);
  });

  it("reuses the existing Stripe customer when there is one", async () => {
    const { calls, fetchImpl } = capture({ url: "https://checkout.stripe.com/c/pay/cs_test_2" });
    await createCheckoutSessionUrl(config, { priceId: "price_starter", organizationId: org, customerId: "cus_9", email: "owner@example.com", successUrl: "https://a/s", cancelUrl: "https://a/c" }, fetchImpl);
    const form = new URLSearchParams(String(calls[0].init.body));
    expect(form.get("customer")).toBe("cus_9");
    expect(form.has("customer_email")).toBe(false);
  });

  it("creates a portal session for the customer", async () => {
    const { calls, fetchImpl } = capture({ url: "https://billing.stripe.com/p/session/test_1" });
    expect(await createPortalSessionUrl(config, "cus_9", "https://app.example/settings", fetchImpl)).toBe("https://billing.stripe.com/p/session/test_1");
    expect(calls[0].url).toBe("https://api.stripe.com/v1/billing_portal/sessions");
    expect(Object.fromEntries(new URLSearchParams(String(calls[0].init.body)))).toEqual({ customer: "cus_9", return_url: "https://app.example/settings" });
  });

  it("fails on an error response or a response without a safe URL, without leaking the key", async () => {
    const args = { priceId: "price_starter", organizationId: org, customerId: null, email: "o@example.com", successUrl: "https://a/s", cancelUrl: "https://a/c" };
    await expect(createCheckoutSessionUrl(config, args, capture({ error: { message: "No such price" } }, 400).fetchImpl)).rejects.toThrow(/status 400/);
    await expect(createCheckoutSessionUrl(config, args, capture({ url: "http://evil.example" }).fetchImpl)).rejects.toThrow(/no URL/);
    await expect(createPortalSessionUrl(config, "cus_9", "https://a", capture({}).fetchImpl)).rejects.toThrow(/no URL/);
    const error = await createCheckoutSessionUrl(config, args, capture({}, 401).fetchImpl).catch((e: Error) => e);
    expect(String((error as Error).message)).not.toContain(config.secretKey);
  });
});

describe("handleStripeWebhook (against the local database)", () => {
  const admin = createAdminClient();
  let tenant: TestTenant;
  let victim: TestTenant;
  let pending: TestTenant;
  const eventIds: string[] = [];

  const deliver = (body: string, header: string | null = sign(body)) => {
    eventIds.push(JSON.parse(body).id);
    return handleStripeWebhook(body, header, config, admin, NOW);
  };
  const subscription = async (orgId: string) =>
    (await admin.from("subscriptions").select("provider, plan, status, cancel_at_period_end, provider_subscription_id, provider_customer_id").eq("organization_id", orgId).maybeSingle()).data;
  const effectivePlan = async (orgId: string) => (await admin.rpc("org_effective_plan", { p_org: orgId })).data;

  beforeAll(async () => {
    [tenant, victim, pending] = await Promise.all([createTenant("Billing Co"), createTenant("Victim Co"), createTenant("Pending Co")]);
  });
  afterAll(async () => {
    await admin.from("billing_events").delete().in("id", eventIds);
    await cleanupTenants();
  });

  it("rejects an unsigned or wrongly signed delivery and changes nothing", async () => {
    const body = subscriptionEvent({ orgId: tenant.orgId });
    expect((await deliver(body, null)).status).toBe(401);
    expect((await deliver(body, sign(body, "whsec_attacker"))).status).toBe(401);
    expect((await deliver(body, sign(`${body}x`))).status).toBe(401);
    expect(await subscription(tenant.orgId)).toBeNull();
    const recorded = await admin.from("billing_events").select("id").eq("id", JSON.parse(body).id);
    expect(recorded.data).toEqual([]);
  });

  it("activates the plan from a verified event, exactly once", async () => {
    const body = subscriptionEvent({ orgId: tenant.orgId, subscriptionId: "sub_billing_co", price: "price_starter", type: "customer.subscription.created" });
    expect(await deliver(body)).toEqual({ status: 200, body: { received: true, applied: true, duplicate: false } });
    expect(await subscription(tenant.orgId)).toMatchObject({ provider: "stripe", plan: "starter", status: "active", provider_subscription_id: "sub_billing_co", provider_customer_id: "cus_test_1" });
    const event = await admin.from("billing_events").select("provider").eq("id", JSON.parse(body).id).single();
    expect(event.data?.provider).toBe("stripe");

    // Stripe redelivers the same event: acknowledged, not re-applied.
    expect(await deliver(body)).toEqual({ status: 200, body: { received: true, applied: false, duplicate: true } });
  });

  it("later events for the same subscription need no metadata; stale ones are ignored", async () => {
    const upgrade = subscriptionEvent({ subscriptionId: "sub_billing_co", price: "price_business", created: 1_780_500_000 });
    expect((await deliver(upgrade)).body).toMatchObject({ applied: true });
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "business", status: "active" });

    const stale = subscriptionEvent({ subscriptionId: "sub_billing_co", price: "price_starter", status: "past_due", created: 1_780_100_000 });
    await deliver(stale);
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "business", status: "active" });
  });

  it("an unpaid subscription keeps its record but drops to Starter limits", async () => {
    await deliver(subscriptionEvent({ subscriptionId: "sub_billing_co", price: "price_business", status: "unpaid", created: 1_780_600_000 }));
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "business", status: "unpaid" });
    expect(await effectivePlan(tenant.orgId)).toBe("starter");

    await deliver(subscriptionEvent({ subscriptionId: "sub_billing_co", price: "price_business", status: "active", created: 1_780_700_000 }));
    expect(await effectivePlan(tenant.orgId)).toBe("business");
  });

  it("an ended older subscription cannot cancel a newer live one", async () => {
    // The workspace now has a different, live subscription…
    await deliver(subscriptionEvent({ orgId: tenant.orgId, subscriptionId: "sub_billing_co_2", price: "price_professional", created: 1_780_800_000 }));
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "professional", status: "active", provider_subscription_id: "sub_billing_co_2" });
    // …and a late "deleted" for the old one arrives afterwards.
    const late = subscriptionEvent({ orgId: tenant.orgId, subscriptionId: "sub_billing_co", price: "price_business", status: "canceled", type: "customer.subscription.deleted", created: 1_780_900_000 });
    expect((await deliver(late)).body).toMatchObject({ received: true, applied: false });
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "professional", status: "active", provider_subscription_id: "sub_billing_co_2" });

    const cancel = subscriptionEvent({ subscriptionId: "sub_billing_co_2", price: "price_professional", status: "canceled", type: "customer.subscription.deleted", created: 1_781_000_000 });
    await deliver(cancel);
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "professional", status: "canceled" });
    expect(await effectivePlan(tenant.orgId)).toBe("starter");
  });

  it("a checkout whose first payment never completed changes nothing", async () => {
    for (const status of ["incomplete", "incomplete_expired"]) {
      const result = await deliver(subscriptionEvent({ orgId: pending.orgId, subscriptionId: "sub_pending", status, type: "customer.subscription.created" }));
      expect(result).toEqual({ status: 200, body: { received: true, applied: false } });
    }
    expect(await subscription(pending.orgId)).toBeNull();
    expect(await effectivePlan(pending.orgId)).toBe("professional"); // still early access
  });

  it("does not apply an event without a workspace, with an unknown price or for a deleted organization", async () => {
    expect(await deliver(subscriptionEvent({ price: "price_starter" }))).toEqual({ status: 200, body: { received: true, applied: false } });
    await deliver(subscriptionEvent({ orgId: victim.orgId, price: "price_something_else" }));
    expect(await subscription(victim.orgId)).toBeNull();

    const ghost = "33333333-3333-4333-8333-333333333333";
    expect(await deliver(subscriptionEvent({ orgId: ghost }))).toEqual({ status: 200, body: { received: true, applied: false } });
  });

  it("acknowledges non-subscription events without changing anything", async () => {
    const body = JSON.stringify({ id: `evt_other_${Date.now()}`, type: "invoice.paid", created: 1_780_000_000, data: { object: { id: "in_1" } } });
    expect(await deliver(body)).toEqual({ status: 200, body: { received: true, applied: false } });
  });

  it("rejects a signed but malformed payload", async () => {
    const body = JSON.stringify({ hello: "world" });
    const result = await handleStripeWebhook(body, sign(body), config, admin, NOW);
    expect(result.status).toBe(400);
  });
});
