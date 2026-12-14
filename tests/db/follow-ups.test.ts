import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin, asService, asUser, cleanup, closePool, createCustomer, createOrg, createQuote,
  createUser, getQuote, sendQuote,
} from "./helpers";

let owner: { id: string; email: string };
let org: string;
let customer: string;

type FollowUp = { id: string; kind: string; status: string; attempts: number; idempotency_key: string; scheduled_for: Date; last_error: string | null };

const followUps = async (quoteId: string) =>
  (await admin<FollowUp>("select * from public.follow_ups where quotation_id = $1 order by scheduled_for, kind", [quoteId])).rows;

const claim = (limit = 25, onlyId: string | null = null) =>
  asService(async (q) => (await q<FollowUp>("select * from public.claim_follow_ups($1, $2)", [limit, onlyId])).rows);

const complete = (id: string, success: boolean, error: string | null = null) =>
  asService(async (q) =>
    (await q<{ s: string }>("select public.complete_follow_up($1, $2, $3, $4) as s", [id, success, success ? "msg_1" : null, error])).rows[0].s,
  );

const makeDue = (quoteId: string) =>
  admin("update public.follow_ups set scheduled_for = now() - interval '1 minute' where quotation_id = $1 and status = 'pending'", [quoteId]);

/** Claims everything due but only returns the rows of one quote (other test data may be due too). */
async function claimFor(quoteId: string) {
  const rows = await asService(async (q) =>
    (await q<FollowUp & { quotation_id: string }>("select * from public.claim_follow_ups(100)")).rows,
  );
  return rows.filter((r) => r.quotation_id === quoteId);
}

async function sentQuote() {
  const id = await createQuote(owner.id, org, customer);
  const sent = await sendQuote(owner.id, id);
  return { id, ...sent };
}

beforeAll(async () => {
  owner = await createUser("owner");
  org = await createOrg(owner.id, "Reminder Co");
  customer = await createCustomer(owner.id, org);
});

afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("scheduling", () => {
  it("sending schedules one delivery and one reminder per configured day", async () => {
    const { id, deliveryId } = await sentQuote();
    const rows = await followUps(id);
    expect(rows.map((r) => [r.kind, r.status, r.idempotency_key])).toEqual([
      ["delivery", "pending", `${id}:delivery`],
      ["reminder", "pending", `${id}:reminder:3`],
      ["reminder", "pending", `${id}:reminder:7`],
    ]);
    expect(deliveryId).toBe(rows[0].id);
    const sentAt = (await getQuote(id)).sent_at as Date;
    const days = rows.slice(1).map((r) => Math.round((r.scheduled_for.getTime() - sentAt.getTime()) / 86_400_000));
    expect(days).toEqual([3, 7]);
  });

  it("the idempotency key makes re-scheduling the same reminder impossible", async () => {
    const { id } = await sentQuote();
    await expect(
      admin(
        `insert into public.follow_ups (organization_id, quotation_id, kind, scheduled_for, idempotency_key)
         values ($1, $2, 'reminder', now(), $3)`,
        [org, id, `${id}:reminder:3`],
      ),
    ).rejects.toThrow(/duplicate key/);
    expect(await followUps(id)).toHaveLength(3);
  });

  it("schedules nothing when the customer has no email", async () => {
    const noEmail = await createCustomer(owner.id, org, { name: "No Email", email: "" });
    const id = await createQuote(owner.id, org, noEmail);
    const { deliveryId } = await sendQuote(owner.id, id);
    expect(deliveryId).toBeNull();
    expect(await followUps(id)).toHaveLength(0);
    expect((await getQuote(id)).status).toBe("sent");
  });

  it("respects the organization's reminder settings and the expiry date", async () => {
    const o = await createUser("settings");
    const orgS = await createOrg(o.id, "Settings Co");
    const c = await createCustomer(o.id, orgS);
    await asUser(o.id, (q) => q("update public.organizations set reminder_days = '{2,5,30}' where id = $1", [orgS]));
    const expiry = (await admin("select (current_date + 10)::text as d")).rows[0].d;
    const id = await createQuote(o.id, orgS, c, [{ quantity: 1, unitPrice: 10 }], { expiryDate: expiry });
    await sendQuote(o.id, id);
    // The 30-day reminder would fall after expiry and is not scheduled.
    expect((await followUps(id)).map((r) => r.idempotency_key)).toEqual([
      `${id}:delivery`, `${id}:reminder:2`, `${id}:reminder:5`,
    ]);

    await asUser(o.id, (q) => q("update public.organizations set reminders_enabled = false where id = $1", [orgS]));
    const id2 = await createQuote(o.id, orgS, c);
    await sendQuote(o.id, id2);
    expect((await followUps(id2)).map((r) => r.kind)).toEqual(["delivery"]);
  });

  it("the Starter plan gets delivery but no reminders", async () => {
    const o = await createUser("starter");
    const orgS = await createOrg(o.id, "Starter Reminders");
    const c = await createCustomer(o.id, orgS);
    await admin("insert into public.subscriptions (organization_id, plan, status) values ($1, 'starter', 'active')", [orgS]);
    const id = await createQuote(o.id, orgS, c);
    await sendQuote(o.id, id);
    expect((await followUps(id)).map((r) => r.kind)).toEqual(["delivery"]);
  });

  it("rejects invalid reminder settings", async () => {
    for (const days of ["{0}", "{91}", "{3,3}", "{1,2,3,4,5,6}"]) {
      await expect(
        asUser(owner.id, (q) => q("update public.organizations set reminder_days = $2 where id = $1", [org, days])),
        days,
      ).rejects.toThrow(/check constraint/);
    }
  });
});

describe("claiming (no duplicate sends)", () => {
  it("does not claim reminders that are not due yet", async () => {
    const { id } = await sentQuote();
    const mine = await claimFor(id);
    expect(mine.map((r) => r.kind)).toEqual(["delivery"]);
  });

  it("concurrent workers never receive the same follow-up", async () => {
    const quotes = await Promise.all(Array.from({ length: 6 }, () => sentQuote()));
    for (const q of quotes) await makeDue(q.id);
    const ids = new Set(quotes.map((q) => q.id));

    const batches = await Promise.all(
      Array.from({ length: 8 }, () =>
        asService(async (q) =>
          (await q<FollowUp & { quotation_id: string }>("select * from public.claim_follow_ups(100)")).rows,
        ),
      ),
    );
    const claimed = batches.flat().filter((r) => ids.has(r.quotation_id)).map((r) => r.id);
    expect(claimed).toHaveLength(18); // 6 quotes x (delivery + 2 reminders)
    expect(new Set(claimed).size).toBe(18); // each exactly once

    // A further run finds nothing left for these quotes.
    for (const q of quotes) expect(await claimFor(q.id)).toHaveLength(0);
  });

  it("a completed follow-up is never claimed or completed again", async () => {
    const { id, deliveryId } = await sentQuote();
    const [row] = await claim(1, deliveryId);
    expect(row.status).toBe("processing");
    expect(row.attempts).toBe(1);
    expect(await complete(row.id, true)).toBe("sent");
    expect(await claim(1, deliveryId)).toHaveLength(0);
    // A late duplicate report cannot change the outcome.
    expect(await complete(row.id, false, "late failure")).toBe("sent");
    const events = await admin("select type from public.quote_events where quotation_id = $1 and type like 'email%'", [id]);
    expect(events.rows).toEqual([{ type: "email_sent" }]);
  });

  it("claiming a specific id leaves other due rows alone", async () => {
    const a = await sentQuote();
    const b = await sentQuote();
    const rows = await claim(10, a.deliveryId);
    expect(rows.map((r) => r.id)).toEqual([a.deliveryId]);
    expect((await followUps(b.id))[0].status).toBe("pending");
  });

  it("reclaims a follow-up whose worker died, but only after the lock times out", async () => {
    const { id, deliveryId } = await sentQuote();
    await claim(1, deliveryId);
    expect(await claim(1, deliveryId)).toHaveLength(0);
    await admin("update public.follow_ups set locked_at = now() - interval '11 minutes' where id = $1", [deliveryId]);
    const again = await claim(1, deliveryId);
    expect(again).toHaveLength(1);
    expect(again[0].attempts).toBe(2);
    expect((await followUps(id))[0].status).toBe("processing");
  });
});

describe("failures and retries", () => {
  it("retries with backoff, then fails permanently and logs the failure", async () => {
    const { id, deliveryId } = await sentQuote();
    for (let attempt = 1; attempt <= 3; attempt++) {
      const [row] = await claim(1, deliveryId);
      expect(row.attempts).toBe(attempt);
      const status = await complete(row.id, false, `smtp error ${attempt}`);
      if (attempt < 3) {
        expect(status).toBe("pending");
        const current = (await followUps(id)).find((r) => r.id === deliveryId)!;
        expect(current.last_error).toBe(`smtp error ${attempt}`);
        expect(current.scheduled_for.getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
        // Not due again until the backoff has elapsed.
        expect(await claim(1, deliveryId)).toHaveLength(0);
        await makeDue(id);
      } else {
        expect(status).toBe("failed");
      }
    }
    expect(await claim(1, deliveryId)).toHaveLength(0);
    const events = await admin(
      "select type, metadata->>'error' as error from public.quote_events where quotation_id = $1 and type like 'email%'", [id],
    );
    expect(events.rows).toEqual([{ type: "email_failed", error: "smtp error 3" }]);
  });

  it("marks a timed-out final attempt as failed instead of retrying forever", async () => {
    const { deliveryId } = await sentQuote();
    await admin(
      "update public.follow_ups set status = 'processing', attempts = 3, locked_at = now() - interval '11 minutes' where id = $1",
      [deliveryId],
    );
    expect(await claim(1, deliveryId)).toHaveLength(0);
    const r = await admin("select status, last_error from public.follow_ups where id = $1", [deliveryId]);
    expect(r.rows[0]).toEqual({ status: "failed", last_error: "timed out while sending" });
  });
});

describe("cancellation", () => {
  it.each(["accepted", "rejected"])("a customer response (%s) cancels pending and in-flight follow-ups", async (action) => {
    const { id, tokenHash, deliveryId } = await sentQuote();
    await claim(1, deliveryId); // delivery is in flight
    await asService((q) => q("select public.respond_to_quote($1, $2, 'Casey')", [tokenHash, action]));
    expect((await followUps(id)).map((r) => r.status)).toEqual(["cancelled", "cancelled", "cancelled"]);
    await makeDue(id);
    expect(await claimFor(id)).toHaveLength(0);
    // The in-flight worker reporting success afterwards does not un-cancel it.
    expect(await complete(deliveryId!, true)).toBe("cancelled");
  });

  it("expiry cancels reminders", async () => {
    const { id } = await sentQuote();
    await admin("alter table public.quotations disable trigger quotations_before_update");
    await admin("update public.quotations set issue_date = current_date - 10, expiry_date = current_date - 1 where id = $1", [id]);
    await admin("alter table public.quotations enable trigger quotations_before_update");
    await asService((q) => q("select public.expire_overdue_quotes()"));
    expect(new Set((await followUps(id)).map((r) => r.status))).toEqual(new Set(["cancelled"]));
  });

  it("a sent reminder stays sent when the quote is later accepted", async () => {
    const { id, tokenHash, deliveryId } = await sentQuote();
    const [row] = await claim(1, deliveryId);
    await complete(row.id, true);
    await asService((q) => q("select public.respond_to_quote($1, 'accepted', 'Casey')", [tokenHash]));
    expect((await followUps(id)).map((r) => r.status).sort()).toEqual(["cancelled", "cancelled", "sent"]);
  });
});

describe("billing events", () => {
  const apply = (eventId: string, at: string, plan: string, status: string, orgId: string | null = org) =>
    asService(async (q) =>
      (await q<{ applied: boolean }>(
        `select public.apply_subscription_event($1, 'subscription.updated', $2::timestamptz, '{}'::jsonb,
                                                $3::uuid, 'ctm_1', 'sub_' || $3::uuid::text, $4, $5) as applied`,
        [eventId, at, orgId, plan, status],
      )).rows[0].applied,
    );
  const sub = async () =>
    (await admin("select plan, status from public.subscriptions where organization_id = $1", [org])).rows[0];

  it("applies an event once; a redelivered event is ignored", async () => {
    const evt = `evt_${Date.now()}_a`;
    expect(await apply(evt, "2026-01-01T00:00:00Z", "starter", "active")).toBe(true);
    expect(await sub()).toEqual({ plan: "starter", status: "active" });
    expect(await apply(evt, "2026-01-01T00:00:00Z", "business", "active")).toBe(false);
    expect(await sub()).toEqual({ plan: "starter", status: "active" });
    await admin("delete from public.billing_events where id = $1", [evt]);
  });

  it("ignores an older event that arrives after a newer one", async () => {
    const newer = `evt_${Date.now()}_new`;
    const older = `evt_${Date.now()}_old`;
    expect(await apply(newer, "2026-03-01T00:00:00Z", "business", "active")).toBe(true);
    expect(await apply(older, "2026-02-01T00:00:00Z", "starter", "past_due")).toBe(true);
    expect(await sub()).toEqual({ plan: "business", status: "active" });
    await admin("delete from public.billing_events where id = any($1)", [[newer, older]]);
  });

  it("entitlements follow the subscription state", async () => {
    const plan = async () =>
      (await admin<{ p: string }>("select public.org_effective_plan($1) as p", [org])).rows[0].p;
    const evt = `evt_${Date.now()}_c`;
    await apply(evt, "2026-04-01T00:00:00Z", "starter", "active");
    expect(await plan()).toBe("starter");
    await apply(`${evt}_2`, "2026-05-01T00:00:00Z", "starter", "canceled");
    expect(await plan()).toBe("starter"); // a lapsed subscription never grants more than Starter
    await admin("delete from public.billing_events where id like $1", [`${evt}%`]);
  });
});
