import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parsePaddleEvent, signOrganizationRef, verifyPaddleSignature } from "@/lib/billing/paddle";
import { handlePaddleWebhook } from "@/lib/billing/webhook";
import type { PaddleConfig } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanupTenants, createTenant, type TestTenant } from "./helpers";

const config: PaddleConfig = {
  environment: "sandbox",
  apiKey: "test-api-key",
  webhookSecret: "pdl_ntfset_test_secret_0123456789",
  clientToken: "test_client_token",
  prices: { starter: "pri_starter", professional: "pri_professional", business: "pri_business" },
};

const NOW = 1_800_000_000;
const sign = (body: string, secret = config.webhookSecret, ts = NOW) =>
  `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex")}`;

let seq = 0;
function subscriptionEvent(overrides: {
  orgId?: string | null; orgSig?: string | null; price?: string; status?: string; subscriptionId?: string;
  occurredAt?: string; eventId?: string; type?: string; scheduledCancel?: boolean;
} = {}) {
  const custom: Record<string, string> = {};
  if (overrides.orgId) custom.organization_id = overrides.orgId;
  if (overrides.orgSig) custom.organization_sig = overrides.orgSig;
  return JSON.stringify({
    event_id: overrides.eventId ?? `evt_test_${Date.now()}_${seq++}`,
    event_type: overrides.type ?? "subscription.updated",
    occurred_at: overrides.occurredAt ?? "2026-06-01T10:00:00.000Z",
    data: {
      id: overrides.subscriptionId ?? `sub_test_${Date.now()}_${seq}`,
      customer_id: "ctm_test_1",
      status: overrides.status ?? "active",
      items: [{ price: { id: overrides.price ?? "pri_professional" } }],
      current_billing_period: { ends_at: "2026-07-01T10:00:00.000Z" },
      scheduled_change: overrides.scheduledCancel ? { action: "cancel" } : null,
      custom_data: custom,
    },
  });
}

describe("verifyPaddleSignature", () => {
  const body = '{"event_id":"evt_1"}';
  it("accepts a correctly signed body", () => {
    expect(verifyPaddleSignature(body, sign(body), config.webhookSecret, { now: NOW })).toBe(true);
  });
  it.each([
    ["a tampered body", () => verifyPaddleSignature(`${body} `, sign(body), config.webhookSecret, { now: NOW })],
    ["the wrong secret", () => verifyPaddleSignature(body, sign(body, "other-secret"), config.webhookSecret, { now: NOW })],
    ["a stale timestamp (replay)", () => verifyPaddleSignature(body, sign(body, config.webhookSecret, NOW - 301), config.webhookSecret, { now: NOW })],
    ["a timestamp from the future", () => verifyPaddleSignature(body, sign(body, config.webhookSecret, NOW + 301), config.webhookSecret, { now: NOW })],
    ["a missing header", () => verifyPaddleSignature(body, null, config.webhookSecret, { now: NOW })],
    ["a malformed header", () => verifyPaddleSignature(body, "h1=zzzz", config.webhookSecret, { now: NOW })],
    ["a truncated signature", () => verifyPaddleSignature(body, sign(body).slice(0, -2), config.webhookSecret, { now: NOW })],
    ["an empty secret", () => verifyPaddleSignature(body, sign(body, ""), "", { now: NOW })],
  ])("rejects %s", (_name, run) => {
    expect(run()).toBe(false);
  });
});

describe("parsePaddleEvent", () => {
  it("maps price to plan and only trusts a signed organization reference", () => {
    const org = "11111111-1111-4111-8111-111111111111";
    const good = parsePaddleEvent(subscriptionEvent({ orgId: org, orgSig: signOrganizationRef(org), price: "pri_business", scheduledCancel: true }), config.prices);
    expect(good).toMatchObject({ kind: "subscription", plan: "business", status: "active", verifiedOrganizationId: org, cancelAtPeriodEnd: true });

    const unsigned = parsePaddleEvent(subscriptionEvent({ orgId: org }), config.prices);
    expect(unsigned).toMatchObject({ kind: "subscription", verifiedOrganizationId: null });

    const forged = parsePaddleEvent(subscriptionEvent({ orgId: org, orgSig: signOrganizationRef("22222222-2222-4222-8222-222222222222") }), config.prices);
    expect(forged).toMatchObject({ kind: "subscription", verifiedOrganizationId: null });
  });

  it("reports unknown prices, other event types and malformed payloads", () => {
    expect(parsePaddleEvent(subscriptionEvent({ price: "pri_unknown" }), config.prices)).toMatchObject({ kind: "subscription", plan: null });
    expect(parsePaddleEvent(JSON.stringify({ event_id: "e", event_type: "transaction.completed", occurred_at: "2026-06-01T10:00:00Z", data: {} }), config.prices)).toMatchObject({ kind: "ignored" });
    expect(parsePaddleEvent("not json", config.prices).kind).toBe("invalid");
    expect(parsePaddleEvent(subscriptionEvent({ status: "paid_forever" }), config.prices).kind).toBe("invalid");
  });
});

describe("handlePaddleWebhook (against the local database)", () => {
  const admin = createAdminClient();
  let tenant: TestTenant;
  let victim: TestTenant;
  const eventIds: string[] = [];

  const deliver = (body: string, header: string | null = sign(body)) => {
    eventIds.push(JSON.parse(body).event_id);
    return handlePaddleWebhook(body, header, config, admin, NOW);
  };
  const subscription = async (orgId: string) =>
    (await admin.from("subscriptions").select("plan, status, cancel_at_period_end, provider_subscription_id").eq("organization_id", orgId).maybeSingle()).data;
  const signedFor = (t: TestTenant, extra = {}) => subscriptionEvent({ orgId: t.orgId, orgSig: signOrganizationRef(t.orgId), ...extra });

  beforeAll(async () => {
    [tenant, victim] = await Promise.all([createTenant("Billing Co"), createTenant("Victim Co")]);
  });
  afterAll(async () => {
    await admin.from("billing_events").delete().in("id", eventIds);
    await cleanupTenants();
  });

  it("rejects an unsigned or wrongly signed delivery and changes nothing", async () => {
    const body = signedFor(tenant);
    expect((await deliver(body, null)).status).toBe(401);
    expect((await deliver(body, sign(body, "attacker-secret"))).status).toBe(401);
    expect((await deliver(body, sign(`${body}x`))).status).toBe(401);
    expect(await subscription(tenant.orgId)).toBeNull();
    const recorded = await admin.from("billing_events").select("id").eq("id", JSON.parse(body).event_id);
    expect(recorded.data).toEqual([]);
  });

  it("activates the plan from a verified event, exactly once", async () => {
    const body = signedFor(tenant, { subscriptionId: "sub_billing_co", price: "pri_starter", type: "subscription.created" });
    expect(await deliver(body)).toEqual({ status: 200, body: { received: true, applied: true, duplicate: false } });
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "starter", status: "active", provider_subscription_id: "sub_billing_co" });

    // Paddle redelivers the same event: acknowledged, not re-applied.
    expect(await deliver(body)).toEqual({ status: 200, body: { received: true, applied: false, duplicate: true } });
  });

  it("later events for the same subscription need no custom data; stale ones are ignored", async () => {
    const upgrade = subscriptionEvent({ subscriptionId: "sub_billing_co", price: "pri_business", occurredAt: "2026-06-10T00:00:00.000Z" });
    expect((await deliver(upgrade)).body).toMatchObject({ applied: true });
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "business", status: "active" });

    const stale = subscriptionEvent({ subscriptionId: "sub_billing_co", price: "pri_starter", status: "past_due", occurredAt: "2026-06-05T00:00:00.000Z" });
    await deliver(stale);
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "business", status: "active" });

    const cancel = subscriptionEvent({ subscriptionId: "sub_billing_co", price: "pri_business", status: "canceled", type: "subscription.canceled", occurredAt: "2026-06-20T00:00:00.000Z" });
    await deliver(cancel);
    expect(await subscription(tenant.orgId)).toMatchObject({ plan: "business", status: "canceled" });
  });

  it("cannot be pointed at another workspace by forged checkout data", async () => {
    const unsigned = subscriptionEvent({ orgId: victim.orgId, price: "pri_starter" });
    const forged = subscriptionEvent({ orgId: victim.orgId, orgSig: signOrganizationRef(tenant.orgId), price: "pri_starter" });
    for (const body of [unsigned, forged]) {
      expect(await deliver(body)).toEqual({ status: 200, body: { received: true, applied: false } });
    }
    expect(await subscription(victim.orgId)).toBeNull();
  });

  it("does not apply an unknown price or a deleted organization", async () => {
    await deliver(signedFor(victim, { price: "pri_something_else" }));
    expect(await subscription(victim.orgId)).toBeNull();

    const ghost = "33333333-3333-4333-8333-333333333333";
    const result = await deliver(subscriptionEvent({ orgId: ghost, orgSig: signOrganizationRef(ghost) }));
    expect(result).toEqual({ status: 200, body: { received: true, applied: false } });
  });

  it("acknowledges non-subscription events without changing anything", async () => {
    const body = JSON.stringify({ event_id: `evt_other_${Date.now()}`, event_type: "transaction.completed", occurred_at: "2026-06-01T10:00:00.000Z", data: { id: "txn_1" } });
    expect(await deliver(body)).toEqual({ status: 200, body: { received: true, applied: false } });
  });

  it("rejects a signed but malformed payload", async () => {
    const body = JSON.stringify({ hello: "world" });
    const result = await handlePaddleWebhook(body, sign(body), config, admin, NOW);
    expect(result.status).toBe(400);
  });
});
