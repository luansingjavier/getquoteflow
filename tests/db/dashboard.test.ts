import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { summarizeDashboard, type RawDashboardMetrics } from "@/lib/domain/dashboard";
import {
  admin, asService, asUser, cleanup, closePool, createCustomer, createOrg, createQuote, createUser, sendQuote,
} from "./helpers";

/**
 * Fixture (organization "Metrics Co", USD):
 *   draft     1 x  999.99
 *   sent      1 x  100.10
 *   viewed    1 x  200.20
 *   accepted  2 x  300.30 + 1000.00
 *   rejected  1 x  400.40
 *   expired   1 x   50.05
 */
let owner: { id: string; email: string };
let outsider: { id: string; email: string };
let org: string;

const metrics = (userId: string, orgId: string, since: string | null = null) =>
  asUser(userId, async (q) =>
    (await q<{ m: RawDashboardMetrics }>("select public.dashboard_metrics($1, $2::timestamptz) as m", [orgId, since])).rows[0].m,
  );

beforeAll(async () => {
  owner = await createUser("metrics");
  outsider = await createUser("outsider");
  org = await createOrg(owner.id, "Metrics Co");
  const otherOrg = await createOrg(outsider.id, "Noise Co");
  const customer = await createCustomer(owner.id, org);

  const make = async (amount: string, outcome: "draft" | "sent" | "viewed" | "accepted" | "rejected" | "expired") => {
    const id = await createQuote(owner.id, org, customer, [{ quantity: 1, unitPrice: amount }]);
    if (outcome === "draft") return id;
    const { tokenHash } = await sendQuote(owner.id, id, false);
    if (outcome === "viewed") await asService((q) => q("select public.record_quote_view($1)", [tokenHash]));
    if (outcome === "accepted" || outcome === "rejected") {
      await asService((q) => q("select public.respond_to_quote($1, $2, 'Casey')", [tokenHash, outcome]));
    }
    if (outcome === "expired") {
      await admin("alter table public.quotations disable trigger quotations_before_update");
      await admin("update public.quotations set issue_date = current_date - 10, expiry_date = current_date - 1 where id = $1", [id]);
      await admin("alter table public.quotations enable trigger quotations_before_update");
      await asService((q) => q("select public.expire_overdue_quotes()"));
    }
    return id;
  };

  await make("999.99", "draft");
  await make("100.10", "sent");
  await make("200.20", "viewed");
  await make("300.30", "accepted");
  await make("1000.00", "accepted");
  await make("400.40", "rejected");
  await make("50.05", "expired");

  // Another tenant's data must never be counted.
  const otherCustomer = await createCustomer(outsider.id, otherOrg);
  const noise = await createQuote(outsider.id, otherOrg, otherCustomer, [{ quantity: 1, unitPrice: "77777.00" }]);
  await sendQuote(outsider.id, noise, false);
});

afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("dashboard metrics reconcile with the fixture", () => {
  it("counts and sums per status exactly", async () => {
    const raw = await metrics(owner.id, org);
    const byStatus = Object.fromEntries(raw.by_status.map((r) => [r.status, [Number(r.count), r.total]]));
    expect(byStatus).toEqual({
      draft: [1, "999.99"], sent: [1, "100.10"], viewed: [1, "200.20"],
      accepted: [2, "1300.30"], rejected: [1, "400.40"], expired: [1, "50.05"],
    });
    expect(raw.currency).toBe("USD");
    expect(raw.other_currency_count).toBe(0);
  });

  it("derives the headline numbers", async () => {
    const s = summarizeDashboard(await metrics(owner.id, org));
    expect(s.totalQuotes).toBe(7);
    expect(s.counts).toEqual({ draft: 1, sent: 1, viewed: 1, accepted: 2, rejected: 1, expired: 1 });
    expect(s.quotedValue).toBe("2051.05"); // everything except the draft
    expect(s.pendingValue).toBe("300.30"); // sent + viewed
    expect(s.acceptedValue).toBe("1300.30");
    expect(s.decidedCount).toBe(4);
    expect(s.conversionRate).toBe("50.0"); // 2 accepted of 4 decided
  });

  it("matches an independent SUM over the table", async () => {
    const s = summarizeDashboard(await metrics(owner.id, org));
    const direct = await admin(
      `select coalesce(sum(total) filter (where status <> 'draft'), 0)::text as quoted,
              coalesce(sum(total) filter (where status = 'accepted'), 0)::text as accepted,
              count(*)::int as n
       from public.quotations where organization_id = $1`, [org],
    );
    expect([s.quotedValue, s.acceptedValue, s.totalQuotes]).toEqual([direct.rows[0].quoted, direct.rows[0].accepted, direct.rows[0].n]);
  });

  it("puts this month's values in the last of six monthly buckets", async () => {
    const raw = await metrics(owner.id, org);
    expect(raw.monthly).toHaveLength(6);
    expect(raw.monthly.at(-1)).toMatchObject({ quoted: "2051.05", accepted: "1300.30" });
    expect(raw.monthly.slice(0, 5).every((m) => m.quoted === "0" && m.accepted === "0")).toBe(true);
    const months = raw.monthly.map((m) => m.month);
    expect([...months].sort()).toEqual(months);
  });

  it("honours the period filter", async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const s = summarizeDashboard(await metrics(owner.id, org, future));
    expect(s.totalQuotes).toBe(0);
    expect(s.quotedValue).toBe("0.00");
    expect(s.conversionRate).toBeNull();
  });

  it("returns nothing for another organization's id (RLS)", async () => {
    const s = summarizeDashboard(await metrics(outsider.id, org));
    expect(s.totalQuotes).toBe(0);
    expect(s.quotedValue).toBe("0.00");
    expect(s.monthly.every((m) => m.quoted === "0")).toBe(true);
  });

  it("does not mix currencies after the organization changes currency", async () => {
    await asUser(owner.id, (q) => q("update public.organizations set currency = 'GBP' where id = $1", [org]));
    const s = summarizeDashboard(await metrics(owner.id, org));
    expect(s.currency).toBe("GBP");
    expect(s.totalQuotes).toBe(7); // still counted
    expect(s.quotedValue).toBe("0.00"); // but USD amounts are not presented as GBP
    expect(s.otherCurrencyCount).toBe(7);
    await asUser(owner.id, (q) => q("update public.organizations set currency = 'USD' where id = $1", [org]));
  });
});
