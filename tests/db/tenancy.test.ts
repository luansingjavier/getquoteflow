import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin, asAnon, asUser, cleanup, closePool, createCustomer, createOrg, createQuote,
  createUser, pgError, sendQuote,
} from "./helpers";

/**
 * Cross-tenant isolation. Organization A (alice) and Organization B (bob)
 * each own a customer and a sent quote. Every test below acts as alice with
 * her real JWT and tries to reach B's data by its (known/guessed) ids.
 */
let alice: { id: string; email: string };
let bob: { id: string; email: string };
let orgA: string;
let orgB: string;
let customerA: string;
let customerB: string;
let quoteA: string;
let quoteB: string;
let draftB: string;

const TENANT_TABLES = [
  "customers", "quotations", "quotation_items", "quote_events",
  "follow_ups", "subscriptions", "activities",
] as const;

beforeAll(async () => {
  alice = await createUser("alice");
  bob = await createUser("bob");
  orgA = await createOrg(alice.id, "Alpha Roofing");
  orgB = await createOrg(bob.id, "Bravo Plumbing");
  customerA = await createCustomer(alice.id, orgA);
  customerB = await createCustomer(bob.id, orgB, { notes: "internal: slow payer" });
  quoteA = await createQuote(alice.id, orgA, customerA);
  quoteB = await createQuote(bob.id, orgB, customerB);
  draftB = await createQuote(bob.id, orgB, customerB);
  await sendQuote(bob.id, quoteB);
  await admin(
    `insert into public.subscriptions (organization_id, plan, status) values ($1, 'business', 'active')`,
    [orgB],
  );
});

afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("reads", () => {
  it("B's fixture rows really exist (so empty results below mean isolation, not missing data)", async () => {
    for (const table of TENANT_TABLES) {
      const r = await admin(`select count(*)::int as n from public.${table} where organization_id = $1`, [orgB]);
      expect(r.rows[0].n, table).toBeGreaterThan(0);
    }
  });

  it.each(TENANT_TABLES)("alice sees none of B's rows in %s", async (table) => {
    const rows = await asUser(alice.id, (q) =>
      q(`select 1 from public.${table} where organization_id = $1`, [orgB]),
    );
    expect(rows.rowCount).toBe(0);
  });

  it("alice cannot read B's organization, membership or owner profile", async () => {
    await asUser(alice.id, async (q) => {
      expect((await q("select 1 from public.organizations where id = $1", [orgB])).rowCount).toBe(0);
      expect((await q("select 1 from public.memberships where organization_id = $1", [orgB])).rowCount).toBe(0);
      expect((await q("select 1 from public.profiles where id = $1", [bob.id])).rowCount).toBe(0);
    });
  });

  it("alice cannot read B's rows by guessed primary key", async () => {
    await asUser(alice.id, async (q) => {
      expect((await q("select 1 from public.customers where id = $1", [customerB])).rowCount).toBe(0);
      expect((await q("select 1 from public.quotations where id = $1", [quoteB])).rowCount).toBe(0);
      expect((await q("select 1 from public.quotation_items where quotation_id = $1", [quoteB])).rowCount).toBe(0);
    });
  });

  it("an unfiltered select returns only the caller's own organization", async () => {
    const orgs = await asUser(alice.id, (q) => q<{ organization_id: string }>(
      "select distinct organization_id from public.quotations",
    ));
    expect(orgs.rows.map((r) => r.organization_id)).toEqual([orgA]);
  });

  it("alice still sees her own data", async () => {
    await asUser(alice.id, async (q) => {
      expect((await q("select 1 from public.customers where id = $1", [customerA])).rowCount).toBe(1);
      expect((await q("select 1 from public.quotations where id = $1", [quoteA])).rowCount).toBe(1);
    });
  });
});

describe("writes", () => {
  it("alice cannot update B's rows (0 rows affected, data unchanged)", async () => {
    await asUser(alice.id, async (q) => {
      expect((await q("update public.customers set name = 'hacked' where id = $1", [customerB])).rowCount).toBe(0);
      expect((await q("update public.quotations set title = 'hacked' where id = $1", [draftB])).rowCount).toBe(0);
      expect((await q("update public.quotation_items set unit_price = 1 where quotation_id = $1", [draftB])).rowCount).toBe(0);
      expect((await q("update public.organizations set name = 'hacked' where id = $1", [orgB])).rowCount).toBe(0);
    });
    const c = await admin("select name from public.customers where id = $1", [customerB]);
    expect(c.rows[0].name).toBe("Casey Customer");
    const o = await admin("select name from public.organizations where id = $1", [orgB]);
    expect(o.rows[0].name).toBe("Bravo Plumbing");
  });

  it("alice cannot delete B's rows", async () => {
    await asUser(alice.id, async (q) => {
      expect((await q("delete from public.quotation_items where quotation_id = $1", [draftB])).rowCount).toBe(0);
      expect((await q("delete from public.quotations where id = $1", [draftB])).rowCount).toBe(0);
      expect((await q("delete from public.customers where id = $1", [customerB])).rowCount).toBe(0);
    });
    expect((await admin("select 1 from public.quotations where id = $1", [draftB])).rowCount).toBe(1);
  });

  it("alice cannot insert a customer into B's organization", async () => {
    await expect(
      asUser(alice.id, (q) =>
        q("insert into public.customers (organization_id, name) values ($1, 'Planted')", [orgB]),
      ),
    ).rejects.toSatisfy(pgError({ code: "42501" }));
  });

  it("alice cannot insert a quote into B's organization", async () => {
    await expect(
      asUser(alice.id, (q) =>
        q("insert into public.quotations (organization_id, customer_id) values ($1, $2)", [orgB, customerB]),
      ),
    ).rejects.toSatisfy(pgError({ code: "42501" }));
  });

  it("alice cannot attach B's customer to a quote in her own organization", async () => {
    await expect(
      asUser(alice.id, (q) =>
        q("insert into public.quotations (organization_id, customer_id) values ($1, $2)", [orgA, customerB]),
      ),
    ).rejects.toSatisfy(pgError({ code: "23503" }));
  });

  it("alice cannot add line items to B's quote, even labelled with her own organization", async () => {
    await expect(
      asUser(alice.id, (q) =>
        q(
          `insert into public.quotation_items (organization_id, quotation_id, description, quantity, unit_price)
           values ($1, $2, 'x', 1, 1)`,
          [orgA, draftB],
        ),
      ),
    ).rejects.toSatisfy(pgError({ code: "23503" }));
    await expect(
      asUser(alice.id, (q) =>
        q(
          `insert into public.quotation_items (organization_id, quotation_id, description, quantity, unit_price)
           values ($1, $2, 'x', 1, 1)`,
          [orgB, draftB],
        ),
      ),
    ).rejects.toSatisfy(pgError({ code: "42501" }));
  });

  it("alice cannot move her own customer or quote into B's organization", async () => {
    await expect(
      asUser(alice.id, (q) =>
        q("update public.customers set organization_id = $1 where id = $2", [orgB, customerA]),
      ),
    ).rejects.toThrow();
    await expect(
      asUser(alice.id, (q) =>
        q("update public.quotations set organization_id = $1 where id = $2", [orgB, quoteA]),
      ),
    ).rejects.toThrow();
  });

  it("alice cannot send B's draft, and gets the same error as for a missing quote", async () => {
    const forB = asUser(alice.id, (q) =>
      q("select public.send_quotation($1, $2)", [draftB, "a".repeat(64)]),
    );
    await expect(forB).rejects.toSatisfy(pgError({ hint: "not_found" }));
    const missing = asUser(alice.id, (q) =>
      q("select public.send_quotation($1, $2)", ["00000000-0000-0000-0000-000000000000", "a".repeat(64)]),
    );
    await expect(missing).rejects.toSatisfy(pgError({ hint: "not_found" }));
  });
});

describe("membership cannot be forged or escalated", () => {
  it("a user cannot insert a membership for themselves in another organization", async () => {
    await expect(
      asUser(alice.id, (q) =>
        q("insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'owner')", [orgB, alice.id]),
      ),
    ).rejects.toSatisfy(pgError({ code: "42501" }));
  });

  it("a user cannot insert an organization directly", async () => {
    await expect(
      asUser(alice.id, (q) => q("insert into public.organizations (name) values ('Rogue')")),
    ).rejects.toSatisfy(pgError({ code: "42501" }));
  });

  it("a user cannot create a second organization", async () => {
    await expect(
      asUser(alice.id, (q) => q("select public.create_organization(p_name => 'Second')")),
    ).rejects.toSatisfy(pgError({ code: "23505" }));
  });

  it("a plain member cannot promote themselves or edit organization settings", async () => {
    const carol = await createUser("carol");
    await asUser(alice.id, (q) =>
      q("select public.add_member_by_email($1, $2, 'member')", [orgA, carol.email]),
    );
    await asUser(carol.id, async (q) => {
      // She is a real member: she can read the org and its customers...
      expect((await q("select 1 from public.customers where id = $1", [customerA])).rowCount).toBe(1);
      // ...but cannot change her role or the organization.
      expect((await q("update public.memberships set role = 'owner' where user_id = $1", [carol.id])).rowCount).toBe(0);
      expect((await q("update public.organizations set name = 'Mine now' where id = $1", [orgA])).rowCount).toBe(0);
    });
    await expect(
      asUser(carol.id, (q) => q("select public.add_member_by_email($1, $2, 'member')", [orgA, bob.email])),
    ).rejects.toSatisfy(pgError({ hint: "forbidden" }));
  });

  it("a removed member loses access immediately", async () => {
    const dave = await createUser("dave");
    await asUser(alice.id, (q) => q("select public.add_member_by_email($1, $2, 'admin')", [orgA, dave.email]));
    const before = await asUser(dave.id, (q) => q("select 1 from public.customers where organization_id = $1", [orgA]));
    expect(before.rowCount).toBeGreaterThan(0);

    await asUser(alice.id, (q) =>
      q("update public.memberships set status = 'removed' where organization_id = $1 and user_id = $2", [orgA, dave.id]),
    );
    const after = await asUser(dave.id, (q) => q("select 1 from public.customers where organization_id = $1", [orgA]));
    expect(after.rowCount).toBe(0);
  });

  it("the last owner cannot be removed or demoted", async () => {
    await expect(
      asUser(alice.id, (q) =>
        q("update public.memberships set role = 'member' where organization_id = $1 and user_id = $2", [orgA, alice.id]),
      ),
    ).rejects.toThrow(/at least one active owner/);
    await expect(
      asUser(alice.id, (q) =>
        q("update public.memberships set status = 'removed' where organization_id = $1 and user_id = $2", [orgA, alice.id]),
      ),
    ).rejects.toThrow(/at least one active owner/);
  });

  it("the seat limit of the effective plan is enforced", async () => {
    // orgA has no subscription => early access (Professional, 3 seats).
    // Active so far: alice + carol (dave was removed).
    const erin = await createUser("erin");
    const frank = await createUser("frank");
    await asUser(alice.id, (q) => q("select public.add_member_by_email($1, $2, 'member')", [orgA, erin.email]));
    await expect(
      asUser(alice.id, (q) => q("select public.add_member_by_email($1, $2, 'member')", [orgA, frank.email])),
    ).rejects.toSatisfy(pgError({ hint: "seat_limit_reached" }));
  });
});

describe("anonymous callers", () => {
  it.each([...TENANT_TABLES, "organizations", "memberships", "profiles", "billing_events", "rate_limits"])(
    "anon has no access to %s",
    async (table) => {
      await expect(asAnon((q) => q(`select 1 from public.${table} limit 1`))).rejects.toSatisfy(
        pgError({ code: "42501" }),
      );
    },
  );

  it.each([
    ["respond_to_quote", "select public.respond_to_quote($1, 'accepted', 'Mallory')"],
    ["record_quote_view", "select public.record_quote_view($1)"],
  ])("anon and authenticated cannot call %s directly", async (_name, sql) => {
    const hash = "b".repeat(64);
    await expect(asAnon((q) => q(sql, [hash]))).rejects.toSatisfy(pgError({ code: "42501" }));
    await expect(asUser(alice.id, (q) => q(sql, [hash]))).rejects.toSatisfy(pgError({ code: "42501" }));
  });

  it("authenticated users cannot call service-only workflows", async () => {
    for (const sql of [
      "select * from public.claim_follow_ups(10)",
      "select public.expire_overdue_quotes()",
      "select public.check_rate_limit('k', 1, 60)",
      "select public.apply_subscription_event('evt', 'x', now(), '{}'::jsonb)",
    ]) {
      await expect(asUser(alice.id, (q) => q(sql)), sql).rejects.toSatisfy(pgError({ code: "42501" }));
    }
  });

  it("members cannot write to read-only tenant tables", async () => {
    for (const sql of [
      `insert into public.subscriptions (organization_id, plan, status) values ('${orgA}', 'business', 'active')`,
      `insert into public.quote_events (organization_id, quotation_id, type, actor) values ('${orgA}', '${quoteA}', 'accepted', 'customer')`,
      `insert into public.activities (organization_id, actor, type, entity_type, summary) values ('${orgA}', 'user', 'x', 'quotation', 'x')`,
      `update public.follow_ups set status = 'cancelled' where organization_id = '${orgA}'`,
      `delete from public.quote_events where organization_id = '${orgA}'`,
    ]) {
      await expect(asUser(alice.id, (q) => q(sql)), sql).rejects.toSatisfy(pgError({ code: "42501" }));
    }
  });
});
