import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin, asService, asUser, cleanup, closePool, createCustomer, createOrg, createQuote, createUser, pgError, sendQuote,
} from "./helpers";

/** Regression tests for defects found in the whole-branch review. */
let owner: { id: string; email: string };
let other: { id: string; email: string };
let org: string;
let customer: string;

const number = async (id: string) => (await admin("select number from public.quotations where id = $1", [id])).rows[0].number as string;

beforeAll(async () => {
  owner = await createUser("rf-owner");
  other = await createUser("rf-other");
  org = await createOrg(owner.id, "Review Fix Co");
  customer = await createCustomer(owner.id, org);
});
afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("membership re-activation", () => {
  it("a removed member cannot be re-activated by a direct update", async () => {
    const membership = await asUser(owner.id, async (q) =>
      (await q<{ id: string }>("select public.add_member_by_email($1, $2, 'member') as id", [org, other.email])).rows[0].id);
    await asUser(owner.id, (q) => q("update public.memberships set status = 'removed' where id = $1", [membership]));
    const theirOrg = await createOrg(other.id, "Their Own Co");

    await expect(
      asUser(owner.id, (q) => q("update public.memberships set status = 'active', role = 'admin' where id = $1", [membership])),
    ).rejects.toSatisfy(pgError({ hint: "use_add_member" }));

    // Re-adding through the checked path is refused too: they now have a workspace.
    await expect(
      asUser(owner.id, (q) => q("select public.add_member_by_email($1, $2, 'member')", [org, other.email])),
    ).rejects.toSatisfy(pgError({ hint: "already_member" }));

    const active = await admin("select organization_id from public.memberships where user_id = $1 and status = 'active'", [other.id]);
    expect(active.rows.map((r) => r.organization_id)).toEqual([theirOrg]);
  });

  it("the database allows at most one active membership per user", async () => {
    const third = await createUser("rf-third");
    await createOrg(third.id, "Third Co");
    await expect(
      admin("insert into public.memberships (organization_id, user_id, role, status) values ($1, $2, 'member', 'active')", [org, third.id]),
    ).rejects.toMatchObject({ code: "23505" });
  });
});

describe("quote numbering", () => {
  it("does not truncate numbers above 9999", async () => {
    await asUser(owner.id, (q) => q("update public.organizations set next_quote_number = 10001 where id = $1", [org]));
    const a = await createQuote(owner.id, org, customer);
    const b = await createQuote(owner.id, org, customer);
    expect([await number(a), await number(b)]).toEqual(["Q-10001", "Q-10002"]);
  });

  it("skips numbers already in use when the counter is rewound", async () => {
    await asUser(owner.id, (q) => q("update public.organizations set next_quote_number = 10001 where id = $1", [org]));
    const c = await createQuote(owner.id, org, customer);
    expect(await number(c)).toBe("Q-10003");
    const next = await admin("select next_quote_number from public.organizations where id = $1", [org]);
    expect(next.rows[0].next_quote_number).toBe(10004);
  });
});

describe("reminders respect the sender's choice", () => {
  it("schedules no emails at all when the quote is sent without email", async () => {
    const id = await createQuote(owner.id, org, customer);
    await sendQuote(owner.id, id, false);
    const rows = await admin("select kind from public.follow_ups where quotation_id = $1", [id]);
    expect(rows.rows).toEqual([]);
  });

  it("still schedules delivery and reminders when email is requested", async () => {
    const id = await createQuote(owner.id, org, customer);
    await sendQuote(owner.id, id, true);
    const rows = await admin("select kind from public.follow_ups where quotation_id = $1 order by scheduled_for", [id]);
    expect(rows.rows.map((r) => r.kind)).toEqual(["delivery", "reminder", "reminder"]);
  });

  it("cancels reminders that are long overdue instead of sending a late burst", async () => {
    const id = await createQuote(owner.id, org, customer);
    await sendQuote(owner.id, id, true);
    await admin("update public.follow_ups set status = 'sent' where quotation_id = $1 and kind = 'delivery'", [id]);
    await admin("update public.follow_ups set scheduled_for = now() - interval '3 days' where quotation_id = $1 and kind = 'reminder' and idempotency_key like '%:3'", [id]);
    await admin("update public.follow_ups set scheduled_for = now() - interval '1 hour' where quotation_id = $1 and kind = 'reminder' and idempotency_key like '%:7'", [id]);
    await asService((q) => q("select * from public.claim_follow_ups(100)"));
    const rows = await admin("select idempotency_key, status from public.follow_ups where quotation_id = $1 and kind = 'reminder' order by idempotency_key", [id]);
    expect(rows.rows.map((r) => r.status)).toEqual(["cancelled", "processing"]);
  });

  it("never claims a reminder for a quote past its expiry date", async () => {
    const id = await createQuote(owner.id, org, customer);
    await sendQuote(owner.id, id, true);
    await admin("alter table public.quotations disable trigger quotations_before_update");
    await admin("update public.quotations set issue_date = current_date - 10, expiry_date = current_date - 1 where id = $1", [id]);
    await admin("alter table public.quotations enable trigger quotations_before_update");
    await admin("update public.follow_ups set scheduled_for = now() - interval '1 minute' where quotation_id = $1", [id]);
    const claimed = await asService((q) => q("select id from public.claim_follow_ups(100) where quotation_id = $1", [id]));
    expect(claimed.rows).toEqual([]);
  });
});

describe("plan after a subscription ends", () => {
  it("a cancelled subscriber does not get more than they paid for", async () => {
    const plan = async () => (await admin("select public.org_effective_plan($1) as p", [org])).rows[0].p;
    expect(await plan()).toBe("professional"); // never subscribed: early access
    await admin("insert into public.subscriptions (organization_id, plan, status) values ($1, 'starter', 'canceled')", [org]);
    expect(await plan()).toBe("starter");
    await admin("update public.subscriptions set plan = 'business', status = 'paused' where organization_id = $1", [org]);
    expect(await plan()).toBe("starter");
    await admin("update public.subscriptions set status = 'active' where organization_id = $1", [org]);
    expect(await plan()).toBe("business");
    await admin("delete from public.subscriptions where organization_id = $1", [org]);
  });
});
