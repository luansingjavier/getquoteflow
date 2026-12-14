import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin, asService, cleanup, closePool, createCustomer, createOrg, createQuote,
  createUser, getQuote, sendQuote,
} from "./helpers";

let owner: { id: string; email: string };
let org: string;
let customer: string;

const respond = (hash: string, action: string, name = "Casey Customer", note: string | null = null) =>
  asService(async (q) => {
    const r = await q<{ result: string }>(
      "select public.respond_to_quote($1, $2, $3, $4) as result", [hash, action, name, note],
    );
    return r.rows[0].result;
  });

const view = (hash: string) => asService((q) => q("select public.record_quote_view($1)", [hash]));

const events = async (id: string) =>
  (await admin("select type, actor from public.quote_events where quotation_id = $1 order by created_at, type", [id])).rows;

async function sentQuote(expiryDate: string | null = null) {
  const id = await createQuote(owner.id, org, customer, [{ quantity: 1, unitPrice: "100.00" }], { expiryDate });
  const { tokenHash } = await sendQuote(owner.id, id);
  return { id, tokenHash };
}

beforeAll(async () => {
  owner = await createUser("owner");
  org = await createOrg(owner.id, "Public Co");
  customer = await createCustomer(owner.id, org);
});

afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("view tracking", () => {
  it("first view moves sent -> viewed as the customer; later views are no-ops", async () => {
    const { id, tokenHash } = await sentQuote();
    await view(tokenHash);
    await view(tokenHash);
    await view(tokenHash);
    const q = await getQuote(id);
    expect(q.status).toBe("viewed");
    expect(q.viewed_at).not.toBeNull();
    expect((await events(id)).filter((e) => e.type === "viewed")).toEqual([{ type: "viewed", actor: "customer" }]);
  });

  it("an unknown token changes nothing", async () => {
    await expect(view("d".repeat(64))).resolves.toBeDefined();
  });
});

describe("accept / reject", () => {
  it("accepts once, records who and when, attributed to the customer", async () => {
    const { id, tokenHash } = await sentQuote();
    expect(await respond(tokenHash, "accepted", "  Casey Customer  ", "Please start Monday")).toBe("accepted");
    const q = await getQuote(id);
    expect(q.status).toBe("accepted");
    expect(q.response_name).toBe("Casey Customer");
    expect(q.response_note).toBe("Please start Monday");
    expect(q.responded_at).not.toBeNull();
    expect((await events(id)).at(-1)).toEqual({ type: "accepted", actor: "customer" });
  });

  it("rejects from the viewed state", async () => {
    const { id, tokenHash } = await sentQuote();
    await view(tokenHash);
    expect(await respond(tokenHash, "rejected")).toBe("rejected");
    expect((await getQuote(id)).status).toBe("rejected");
  });

  it("replay: a second response of either kind is refused and changes nothing", async () => {
    const { id, tokenHash } = await sentQuote();
    expect(await respond(tokenHash, "accepted", "First")).toBe("accepted");
    const before = await getQuote(id);
    expect(await respond(tokenHash, "accepted", "Second")).toBe("already_responded");
    expect(await respond(tokenHash, "rejected", "Third")).toBe("already_responded");
    const after = await getQuote(id);
    expect(after.status).toBe("accepted");
    expect(after.response_name).toBe("First");
    expect(after.responded_at).toEqual(before.responded_at);
    expect((await events(id)).filter((e) => ["accepted", "rejected"].includes(e.type))).toHaveLength(1);
  });

  it("concurrent accept + reject: exactly one wins", async () => {
    const { id, tokenHash } = await sentQuote();
    const results = await Promise.all([
      respond(tokenHash, "accepted", "A"),
      respond(tokenHash, "rejected", "B"),
      respond(tokenHash, "accepted", "C"),
      respond(tokenHash, "rejected", "D"),
    ]);
    expect(results.filter((r) => r === "already_responded")).toHaveLength(3);
    const winner = results.find((r) => r !== "already_responded");
    expect((await getQuote(id)).status).toBe(winner);
    expect((await events(id)).filter((e) => ["accepted", "rejected"].includes(e.type))).toHaveLength(1);
  });

  it("an unknown token is not found", async () => {
    expect(await respond("e".repeat(64), "accepted")).toBe("not_found");
  });

  it("an expired quote cannot be accepted and is marked expired by the system", async () => {
    const { id, tokenHash } = await sentQuote();
    // Simulate time passing: the expiry date is now in the past.
    await admin("alter table public.quotations disable trigger quotations_before_update");
    await admin(
      "update public.quotations set issue_date = current_date - 10, expiry_date = current_date - 1 where id = $1", [id],
    );
    await admin("alter table public.quotations enable trigger quotations_before_update");

    expect(await respond(tokenHash, "accepted")).toBe("expired");
    expect((await getQuote(id)).status).toBe("expired");
    expect((await events(id)).at(-1)).toEqual({ type: "expired", actor: "system" });
    expect(await respond(tokenHash, "accepted")).toBe("expired");
    // Viewing an expired quote does not revive it.
    await view(tokenHash);
    expect((await getQuote(id)).status).toBe("expired");
  });

  it("a quote is still valid on its expiry date", async () => {
    const today = (await admin("select current_date::text as d")).rows[0].d;
    const { tokenHash } = await sentQuote(today);
    expect(await respond(tokenHash, "accepted")).toBe("accepted");
  });

  it("validates the action, name and note", async () => {
    const { id, tokenHash } = await sentQuote();
    await expect(respond(tokenHash, "paid")).rejects.toThrow(/invalid action/);
    await expect(respond(tokenHash, "accepted", "   ")).rejects.toThrow(/name/);
    await expect(respond(tokenHash, "accepted", "x".repeat(121))).rejects.toThrow(/name/);
    await expect(respond(tokenHash, "accepted", "Casey", "n".repeat(2001))).rejects.toThrow(/note/);
    expect((await getQuote(id)).status).toBe("sent");
  });
});

describe("expiry job", () => {
  it("expires only overdue open quotes", async () => {
    const overdue = await sentQuote();
    const open = await sentQuote();
    const accepted = await sentQuote();
    await respond(accepted.tokenHash, "accepted");
    const draft = await createQuote(owner.id, org, customer);

    await admin("alter table public.quotations disable trigger quotations_before_update");
    await admin(
      "update public.quotations set issue_date = current_date - 10, expiry_date = current_date - 1 where id = any($1::uuid[])",
      [[overdue.id, accepted.id, draft]],
    );
    await admin("alter table public.quotations enable trigger quotations_before_update");

    const count = await asService(async (q) =>
      (await q<{ n: number }>("select public.expire_overdue_quotes() as n")).rows[0].n,
    );
    expect(count).toBeGreaterThanOrEqual(1);
    expect((await getQuote(overdue.id)).status).toBe("expired");
    expect((await getQuote(open.id)).status).toBe("sent");
    expect((await getQuote(accepted.id)).status).toBe("accepted");
    expect((await getQuote(draft)).status).toBe("draft");
  });

  it("a member cannot send a quote whose expiry date has already passed", async () => {
    const id = await createQuote(owner.id, org, customer);
    await admin("alter table public.quotations disable trigger quotations_before_update");
    await admin("update public.quotations set issue_date = current_date - 10, expiry_date = current_date - 1 where id = $1", [id]);
    await admin("alter table public.quotations enable trigger quotations_before_update");
    await expect(sendQuote(owner.id, id)).rejects.toThrow(/expiry date is in the past/);
  });
});

describe("rate limiting", () => {
  it("allows up to the limit within a window, then refuses", async () => {
    const key = `test:${Date.now()}:${Math.random()}`;
    const results: boolean[] = [];
    for (let i = 0; i < 7; i++) {
      results.push(await asService(async (q) =>
        (await q<{ ok: boolean }>("select public.check_rate_limit($1, 5, 3600) as ok", [key])).rows[0].ok,
      ));
    }
    expect(results).toEqual([true, true, true, true, true, false, false]);
    await admin("delete from public.rate_limits where key = $1", [key]);
  });

  it("counts concurrent calls exactly", async () => {
    const key = `test-c:${Date.now()}:${Math.random()}`;
    const results = await Promise.all(
      Array.from({ length: 12 }, () => asService(async (q) =>
        (await q<{ ok: boolean }>("select public.check_rate_limit($1, 5, 3600) as ok", [key])).rows[0].ok,
      )),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
    await admin("delete from public.rate_limits where key = $1", [key]);
  });
});
