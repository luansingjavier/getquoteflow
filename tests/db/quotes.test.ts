import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calculateQuote } from "@/lib/domain/money";
import { QUOTE_FIXTURES } from "../fixtures-quotes";
import {
  admin, asService, asUser, cleanup, closePool, createCustomer, createOrg, createQuote,
  createUser, getQuote, pgError, sendQuote,
} from "./helpers";

let owner: { id: string; email: string };
let org: string;
let customer: string;

beforeAll(async () => {
  owner = await createUser("owner");
  org = await createOrg(owner.id, "Calc Co");
  customer = await createCustomer(owner.id, org);
});

afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("server-authoritative totals", () => {
  for (const fixture of QUOTE_FIXTURES.filter((f) => f.lines.length > 0)) {
    it(`database matches fixture and the TypeScript preview: ${fixture.name}`, async () => {
      const id = await createQuote(owner.id, org, customer, fixture.lines.map((l) => ({
        quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent, taxRate: l.taxRate,
      })), { discountType: fixture.discount.type, discountValue: fixture.discount.type === "none" ? "0" : fixture.discount.value });
      const q = await getQuote(id);
      const stored = { subtotal: q.subtotal, discountTotal: q.discount_total, taxTotal: q.tax_total, total: q.total };
      expect(stored).toEqual(fixture.expected);
      const preview = calculateQuote(fixture.lines, fixture.discount);
      expect(stored).toEqual({
        subtotal: preview.subtotal, discountTotal: preview.discountTotal,
        taxTotal: preview.taxTotal, total: preview.total,
      });
    });
  }

  it("ignores totals supplied by the client on insert and update", async () => {
    const id = await asUser(owner.id, async (q) => {
      const r = await q<{ id: string }>(
        `insert into public.quotations (organization_id, customer_id, subtotal, tax_total, total, status, number, currency)
         values ($1, $2, 999999, 999999, 999999, 'accepted', 'FAKE-1', 'EUR') returning id`,
        [org, customer],
      );
      return r.rows[0].id;
    });
    let q = await getQuote(id);
    expect(q.total).toBe("0.00");
    expect(q.status).toBe("draft");
    expect(q.number).not.toBe("FAKE-1");
    expect(q.currency).toBe("USD");

    await asUser(owner.id, (qq) =>
      qq("update public.quotations set total = 1, subtotal = 1, number = 'FAKE-2' where id = $1", [id]),
    );
    q = await getQuote(id);
    expect(q.total).toBe("0.00");
    expect(q.number).not.toBe("FAKE-2");
  });

  it("ignores line amounts supplied by the client", async () => {
    const id = await createQuote(owner.id, org, customer, []);
    await asUser(owner.id, (q) =>
      q(
        `insert into public.quotation_items (organization_id, quotation_id, description, quantity, unit_price, line_total, line_subtotal)
         values ($1, $2, 'Work', 2, 10, 0.01, 0.01)`,
        [org, id],
      ),
    );
    const item = await admin("select line_subtotal, line_total from public.quotation_items where quotation_id = $1", [id]);
    expect(item.rows[0]).toEqual({ line_subtotal: "20.00", line_total: "20.00" });
    expect((await getQuote(id)).total).toBe("20.00");
  });

  it("recomputes when items are edited or removed", async () => {
    const id = await createQuote(owner.id, org, customer, [
      { quantity: 1, unitPrice: "100.00", taxRate: 10 },
      { quantity: 2, unitPrice: "50.00", taxRate: 10 },
    ]);
    expect((await getQuote(id)).total).toBe("220.00");
    await asUser(owner.id, (q) =>
      q("update public.quotation_items set quantity = 3 where quotation_id = $1 and position = 1", [id]),
    );
    expect((await getQuote(id)).total).toBe("275.00");
    await asUser(owner.id, (q) =>
      q("delete from public.quotation_items where quotation_id = $1 and position = 0", [id]),
    );
    expect((await getQuote(id)).total).toBe("165.00");
  });

  it("rejects invalid amounts", async () => {
    const id = await createQuote(owner.id, org, customer, []);
    const insert = (cols: string, vals: string) =>
      asUser(owner.id, (q) =>
        q(
          `insert into public.quotation_items (organization_id, quotation_id, description, ${cols})
           values ($1, $2, 'x', ${vals})`,
          [org, id],
        ),
      );
    await expect(insert("quantity, unit_price", "-1, 10")).rejects.toSatisfy(pgError({ code: "23514" }));
    await expect(insert("quantity, unit_price", "1, -10")).rejects.toSatisfy(pgError({ code: "23514" }));
    await expect(insert("quantity, unit_price, discount_percent", "1, 10, 101")).rejects.toSatisfy(pgError({ code: "23514" }));
    await expect(insert("quantity, unit_price, tax_rate", "1, 10, 150")).rejects.toSatisfy(pgError({ code: "23514" }));
    await expect(
      asUser(owner.id, (q) =>
        q("update public.quotations set discount_type = 'percent', discount_value = 120 where id = $1", [id]),
      ),
    ).rejects.toSatisfy(pgError({ code: "23514" }));
  });
});

describe("numbering", () => {
  it("allocates sequential, unique numbers per organization, also under concurrency", async () => {
    const o = await createUser("numbering");
    const orgN = await createOrg(o.id, "Numbering Co");
    const cust = await createCustomer(o.id, orgN);
    const ids = await Promise.all(
      Array.from({ length: 8 }, () => createQuote(o.id, orgN, cust, [])),
    );
    const r = await admin("select number from public.quotations where id = any($1::uuid[]) order by number", [ids]);
    expect(r.rows.map((x) => x.number)).toEqual([
      "Q-0001", "Q-0002", "Q-0003", "Q-0004", "Q-0005", "Q-0006", "Q-0007", "Q-0008",
    ]);
  });

  it("uses the organization's prefix and next number", async () => {
    const o = await createUser("prefix");
    const orgP = await createOrg(o.id, "Prefix Co");
    const cust = await createCustomer(o.id, orgP);
    await asUser(o.id, (q) =>
      q("update public.organizations set quote_prefix = 'EST-', next_quote_number = 250 where id = $1", [orgP]),
    );
    const id = await createQuote(o.id, orgP, cust, []);
    expect((await getQuote(id)).number).toBe("EST-0250");
  });
});

describe("status transitions", () => {
  it("draft -> sent requires at least one item", async () => {
    const id = await createQuote(owner.id, org, customer, []);
    await expect(sendQuote(owner.id, id)).rejects.toSatisfy(pgError({ hint: "quote_empty" }));
    expect((await getQuote(id)).status).toBe("draft");
  });

  it("a direct status update cannot skip the send workflow or jump states", async () => {
    const id = await createQuote(owner.id, org, customer);
    for (const status of ["viewed", "accepted", "rejected", "expired"]) {
      await expect(
        asUser(owner.id, (q) => q("update public.quotations set status = $2 where id = $1", [id, status])),
        status,
      ).rejects.toSatisfy(pgError({ hint: "invalid_transition" }));
    }
    // draft -> sent without a public token is refused too
    await expect(
      asUser(owner.id, (q) => q("update public.quotations set status = 'sent' where id = $1", [id])),
    ).rejects.toSatisfy(pgError({ hint: "quote_missing_token" }));
  });

  it("sending stamps sent_at, records an event and an activity", async () => {
    const id = await createQuote(owner.id, org, customer);
    const { tokenHash } = await sendQuote(owner.id, id);
    const q = await getQuote(id);
    expect(q.status).toBe("sent");
    expect(q.sent_at).not.toBeNull();
    expect(q.public_token_hash).toBe(tokenHash);
    const events = await admin(
      "select type, actor, actor_user_id from public.quote_events where quotation_id = $1 order by created_at, type", [id],
    );
    expect(events.rows).toEqual([
      { type: "created", actor: "user", actor_user_id: owner.id },
      { type: "sent", actor: "user", actor_user_id: owner.id },
    ]);
    const act = await admin("select type from public.activities where entity_id = $1 order by created_at, type", [id]);
    expect(act.rows.map((r) => r.type)).toEqual(["quotation.created", "quotation.sent"]);
  });

  it("a sent quote cannot be sent again, go back to draft, or have its token replaced", async () => {
    const id = await createQuote(owner.id, org, customer);
    const { tokenHash } = await sendQuote(owner.id, id);
    await expect(sendQuote(owner.id, id)).rejects.toSatisfy(pgError({ hint: "invalid_transition" }));
    await expect(
      asUser(owner.id, (q) => q("update public.quotations set status = 'draft' where id = $1", [id])),
    ).rejects.toSatisfy(pgError({ hint: "invalid_transition" }));
    await asUser(owner.id, (q) =>
      q("update public.quotations set public_token_hash = $2 where id = $1", [id, "c".repeat(64)]),
    );
    expect((await getQuote(id)).public_token_hash).toBe(tokenHash);
  });

  it("content and line items are frozen after sending; internal notes stay editable", async () => {
    const id = await createQuote(owner.id, org, customer);
    await sendQuote(owner.id, id);
    for (const sql of [
      "update public.quotations set title = 'changed' where id = $1",
      "update public.quotations set discount_type = 'fixed', discount_value = 50 where id = $1",
      "update public.quotations set terms = 'new terms' where id = $1",
      "update public.quotations set expiry_date = current_date + 90 where id = $1",
      "update public.quotation_items set unit_price = 1 where quotation_id = $1",
      "delete from public.quotation_items where quotation_id = $1",
      `insert into public.quotation_items (organization_id, quotation_id, description, quantity, unit_price)
         values ('${org}', $1, 'sneaky', 1, 1)`,
    ]) {
      await expect(asUser(owner.id, (q) => q(sql, [id])), sql).rejects.toSatisfy(
        pgError({ hint: "quote_not_editable" }),
      );
    }
    await asUser(owner.id, (q) => q("update public.quotations set internal_notes = 'call Tuesday' where id = $1", [id]));
    const q = await getQuote(id);
    expect(q.internal_notes).toBe("call Tuesday");
    expect(q.total).toBe("100.00");
  });

  it("a member may record an acceptance received offline; terminal states are final", async () => {
    const id = await createQuote(owner.id, org, customer);
    await sendQuote(owner.id, id);
    await asUser(owner.id, (q) =>
      q("update public.quotations set status = 'accepted', response_name = 'By phone' where id = $1", [id]),
    );
    const q = await getQuote(id);
    expect(q.status).toBe("accepted");
    expect(q.responded_at).not.toBeNull();
    for (const status of ["draft", "sent", "viewed", "rejected", "expired"]) {
      await expect(
        asUser(owner.id, (qq) => qq("update public.quotations set status = $2 where id = $1", [id, status])),
        status,
      ).rejects.toSatisfy(pgError({ hint: "invalid_transition" }));
    }
  });

  it("lifecycle timestamps cannot be forged without a transition", async () => {
    const id = await createQuote(owner.id, org, customer);
    await asUser(owner.id, (q) =>
      q("update public.quotations set sent_at = now(), responded_at = now(), response_name = 'x' where id = $1", [id]),
    );
    const q = await getQuote(id);
    expect([q.sent_at, q.responded_at, q.response_name]).toEqual([null, null, null]);
  });

  it("only drafts can be deleted; deleting a draft removes its items", async () => {
    const draft = await createQuote(owner.id, org, customer);
    const sent = await createQuote(owner.id, org, customer);
    await sendQuote(owner.id, sent);
    await asUser(owner.id, async (q) => {
      expect((await q("delete from public.quotations where id = $1", [sent])).rowCount).toBe(0);
      expect((await q("delete from public.quotations where id = $1", [draft])).rowCount).toBe(1);
    });
    expect((await admin("select 1 from public.quotation_items where quotation_id = $1", [draft])).rowCount).toBe(0);
    expect((await getQuote(sent)).status).toBe("sent");
  });

  it("a customer with quotations cannot be deleted, only archived", async () => {
    const c = await createCustomer(owner.id, org, { name: "Keeper" });
    await createQuote(owner.id, org, c);
    await expect(
      asUser(owner.id, (q) => q("delete from public.customers where id = $1", [c])),
    ).rejects.toSatisfy(pgError({ code: "23503" }));
    await asUser(owner.id, (q) => q("update public.customers set archived_at = now() where id = $1", [c]));
    const types = await admin("select type from public.activities where entity_id = $1 order by created_at", [c]);
    expect(types.rows.map((r) => r.type)).toEqual(["customer.created", "customer.archived"]);
  });
});

describe("audit trail", () => {
  it("quote_events cannot be altered, even by the service role", async () => {
    const id = await createQuote(owner.id, org, customer);
    await expect(
      asService((q) => q("update public.quote_events set type = 'accepted' where quotation_id = $1", [id])),
    ).rejects.toThrow(/append-only/);
  });

  it("deleting an organization removes all of its data", async () => {
    const o = await createUser("doomed");
    const orgD = await createOrg(o.id, "Doomed Co");
    const c = await createCustomer(o.id, orgD);
    const qid = await createQuote(o.id, orgD, c);
    await sendQuote(o.id, qid);
    await admin("delete from public.organizations where id = $1", [orgD]);
    for (const t of ["customers", "quotations", "quotation_items", "quote_events", "follow_ups", "activities", "memberships"]) {
      const r = await admin(`select 1 from public.${t} where organization_id = $1`, [orgD]);
      expect(r.rowCount, t).toBe(0);
    }
  });
});

describe("plan limits", () => {
  it("Starter is limited to 20 quotes per month; early access is not", async () => {
    const o = await createUser("starter");
    const orgS = await createOrg(o.id, "Starter Co");
    const c = await createCustomer(o.id, orgS);
    await admin("insert into public.subscriptions (organization_id, plan, status) values ($1, 'starter', 'active')", [orgS]);
    for (let i = 0; i < 20; i++) await createQuote(o.id, orgS, c, []);
    await expect(createQuote(o.id, orgS, c, [])).rejects.toSatisfy(pgError({ hint: "quote_limit_reached" }));

    // Cancelling does not lift the limit; only a workspace that never subscribed is in early access.
    await admin("update public.subscriptions set status = 'canceled' where organization_id = $1", [orgS]);
    await expect(createQuote(o.id, orgS, c, [])).rejects.toSatisfy(pgError({ hint: "quote_limit_reached" }));
    await admin("delete from public.subscriptions where organization_id = $1", [orgS]);
    await expect(createQuote(o.id, orgS, c, [])).resolves.toBeTypeOf("string");
  });
});
