import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveQuoteToken } from "@/lib/domain/tokens";
import {
  createCustomer, deleteCustomer, getCustomer, listCustomers, listCustomerQuotes, setCustomerArchived, updateCustomer,
} from "@/lib/services/customers";
import { processFollowUps } from "@/lib/services/follow-ups";
import { checkRateLimit, getPublicQuote, recordPublicView, respondToPublicQuote } from "@/lib/services/public-quote";
import {
  deleteDraft, duplicateQuote, getQuoteDetail, listQuotes, QuoteError, quoteDetailToDocument, recordManualResponse, saveQuote,
} from "@/lib/services/quotes";
import { sendQuote } from "@/lib/services/send-quote";
import { customerSchema } from "@/lib/validation/customer";
import { quoteSchema } from "@/lib/validation/quote";
import {
  admin, anonClient, cleanupTenants, createTenant, fakeTransport, validCustomer, validQuote, type TestTenant,
} from "./helpers";

let a: TestTenant;
let b: TestTenant;
let customerA: string;
let customerB: string;
let quoteB: string;

const customerInput = (overrides = {}) => customerSchema.parse({ ...validCustomer, ...overrides });
const quoteInput = (customerId: string, overrides = {}) => quoteSchema.parse({ ...validQuote(customerId), ...overrides });

beforeAll(async () => {
  [a, b] = await Promise.all([createTenant("Alpha Roofing"), createTenant("Bravo Plumbing")]);
  customerA = await createCustomer(a.ctx, customerInput());
  customerB = await createCustomer(b.ctx, customerInput({ name: "Bob's Client" }));
  quoteB = await saveQuote(b.ctx, null, quoteInput(customerB));
});

afterAll(async () => {
  await cleanupTenants();
});

describe("customers service", () => {
  it("creates, reads, updates, searches, archives and deletes", async () => {
    const id = await createCustomer(a.ctx, customerInput({ name: "Zed O'Brien", company: "Zed Works" }));
    expect((await getCustomer(a.ctx, id))?.name).toBe("Zed O'Brien");

    expect(await updateCustomer(a.ctx, id, customerInput({ name: "Zed O'Brien", city: "Boulder" }))).toBe(true);
    expect((await getCustomer(a.ctx, id))?.city).toBe("Boulder");

    expect((await listCustomers(a.ctx, { search: "o'brien" })).map((c) => c.id)).toEqual([id]);
    expect((await listCustomers(a.ctx, { search: "%" })).length).toBeGreaterThanOrEqual(2); // wildcard is neutralised, not a match-all trick
    expect(await listCustomers(a.ctx, { search: "no-such-customer-xyz" })).toEqual([]);

    expect(await setCustomerArchived(a.ctx, id, true)).toBe(true);
    expect((await listCustomers(a.ctx)).some((c) => c.id === id)).toBe(false);
    expect((await listCustomers(a.ctx, { archived: true })).map((c) => c.id)).toEqual([id]);

    expect(await deleteCustomer(a.ctx, id)).toBe("deleted");
    expect(await getCustomer(a.ctx, id)).toBeNull();
  });

  it("refuses to delete a customer that has quotations", async () => {
    const id = await createCustomer(a.ctx, customerInput({ name: "Has Quotes" }));
    await saveQuote(a.ctx, null, quoteInput(id));
    expect(await deleteCustomer(a.ctx, id)).toBe("has_quotes");
    expect(await getCustomer(a.ctx, id)).not.toBeNull();
  });

  it("cross-tenant: A cannot read, change, archive or delete B's customer by id", async () => {
    expect(await getCustomer(a.ctx, customerB)).toBeNull();
    expect(await updateCustomer(a.ctx, customerB, customerInput({ name: "Hacked" }))).toBe(false);
    expect(await setCustomerArchived(a.ctx, customerB, true)).toBe(false);
    expect(await deleteCustomer(a.ctx, customerB)).toBe("not_found");
    expect(await listCustomerQuotes(a.ctx, customerB)).toEqual([]);
    expect((await listCustomers(a.ctx)).some((c) => c.id === customerB)).toBe(false);

    const untouched = await getCustomer(b.ctx, customerB);
    expect(untouched).toMatchObject({ name: "Bob's Client", archived_at: null });
  });

  it("cross-tenant: a forged context (A's session, B's organization id) gets nothing", async () => {
    const forged = { ...a.ctx, organization: b.ctx.organization };
    expect(await listCustomers(forged)).toEqual([]);
    expect(await getCustomer(forged, customerB)).toBeNull();
    await expect(createCustomer(forged, customerInput({ name: "Planted" }))).rejects.toThrow(/row-level security/);
    await expect(saveQuote(forged, null, quoteInput(customerB))).rejects.toBeInstanceOf(QuoteError);
    const planted = await admin.from("customers").select("id").eq("organization_id", b.orgId).eq("name", "Planted");
    expect(planted.data).toEqual([]);
  });
});

describe("quotes service", () => {
  it("saves a draft atomically with database-computed totals", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    const detail = (await getQuoteDetail(a.ctx, id))!;
    // 1000 @20% + 600 @0% = 1600; 10% off = 160; tax 200 * 0.9 = 180
    expect(detail.quotation).toMatchObject({ status: "draft", subtotal: 1600, discount_total: 160, tax_total: 180, total: 1620 });
    expect(detail.quotation.number).toMatch(/^Q-\d{4}$/);
    expect(detail.items.map((i) => i.description)).toEqual(["Cabinets", "Labour"]);
    expect(detail.events.map((e) => e.type)).toEqual(["created"]);
  });

  it("updates replace the items; a failed update changes nothing", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    await saveQuote(a.ctx, id, quoteInput(customerA, {
      discountType: "none", discountValue: "",
      items: [{ description: "Only item", quantity: "1", unit: "", unitPrice: "99.99", discountPercent: "", taxRate: "" }],
    }));
    let detail = (await getQuoteDetail(a.ctx, id))!;
    expect(detail.items.map((i) => i.description)).toEqual(["Only item"]);
    expect(detail.quotation.total).toBe(99.99);

    // Pointing the quote at another tenant's customer must fail AND roll back the item changes.
    await expect(
      saveQuote(a.ctx, id, quoteInput(customerB, { items: [{ description: "Should not persist", quantity: "1", unit: "", unitPrice: "1", discountPercent: "", taxRate: "" }] })),
    ).rejects.toMatchObject({ code: "invalid_customer" });
    detail = (await getQuoteDetail(a.ctx, id))!;
    expect(detail.items.map((i) => i.description)).toEqual(["Only item"]);
    expect(detail.quotation.customer_id).toBe(customerA);
  });

  it("lists with status filter and search by number, title or customer", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA, { title: "Unique-Deck-Build" }));
    expect((await listQuotes(a.ctx, { search: "unique-deck" })).map((q) => q.id)).toEqual([id]);
    expect((await listQuotes(a.ctx, { search: "Casey" })).some((q) => q.id === id)).toBe(true);
    expect((await listQuotes(a.ctx, { status: "accepted" })).some((q) => q.id === id)).toBe(false);
    expect((await listQuotes(a.ctx, { status: "draft" })).some((q) => q.id === id)).toBe(true);
    expect((await listQuotes(a.ctx, { status: "not-a-status" })).length).toBeGreaterThan(0); // ignored, not an error
  });

  it("duplicates into a new draft with a new number", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    const copyId = await duplicateQuote(a.ctx, id);
    const [original, copy] = await Promise.all([getQuoteDetail(a.ctx, id), getQuoteDetail(a.ctx, copyId)]);
    expect(copy!.quotation.status).toBe("draft");
    expect(copy!.quotation.number).not.toBe(original!.quotation.number);
    expect(copy!.quotation.total).toBe(original!.quotation.total);
    expect(copy!.items).toHaveLength(original!.items.length);
  });

  it("deletes drafts only", async () => {
    const draft = await saveQuote(a.ctx, null, quoteInput(customerA));
    const sent = await saveQuote(a.ctx, null, quoteInput(customerA));
    await sendQuote(a.ctx, sent, { sendEmail: false, transport: null });
    expect(await deleteDraft(a.ctx, sent)).toBe(false);
    expect(await deleteDraft(a.ctx, draft)).toBe(true);
    expect(await getQuoteDetail(a.ctx, draft)).toBeNull();
    expect(await getQuoteDetail(a.ctx, sent)).not.toBeNull();
  });

  it("a sent quote cannot be edited", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    await sendQuote(a.ctx, id, { sendEmail: false, transport: null });
    await expect(saveQuote(a.ctx, id, quoteInput(customerA, { title: "Changed" }))).rejects.toMatchObject({ code: "not_found" });
    expect((await getQuoteDetail(a.ctx, id))!.quotation.title).toBe("Kitchen remodel");
  });

  it("records a manual response once", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    await expect(recordManualResponse(a.ctx, id, "accepted", "phone")).rejects.toMatchObject({ code: "invalid_transition" }); // still a draft
    await sendQuote(a.ctx, id, { sendEmail: false, transport: null });
    await recordManualResponse(a.ctx, id, "accepted", "Agreed by phone");
    await expect(recordManualResponse(a.ctx, id, "rejected", "")).rejects.toMatchObject({ code: "invalid_transition" });
    const detail = (await getQuoteDetail(a.ctx, id))!;
    expect(detail.quotation).toMatchObject({ status: "accepted", response_name: "Agreed by phone" });
    expect(detail.events.at(-1)).toMatchObject({ type: "accepted", actor: "user", actor_user_id: a.userId });
  });

  it("cross-tenant: A cannot read, edit, duplicate, delete, send or respond to B's quote", async () => {
    expect(await getQuoteDetail(a.ctx, quoteB)).toBeNull();
    expect((await listQuotes(a.ctx)).some((q) => q.id === quoteB)).toBe(false);
    await expect(saveQuote(a.ctx, quoteB, quoteInput(customerA))).rejects.toMatchObject({ code: "not_found" });
    await expect(duplicateQuote(a.ctx, quoteB)).rejects.toMatchObject({ code: "not_found" });
    expect(await deleteDraft(a.ctx, quoteB)).toBe(false);
    await expect(sendQuote(a.ctx, quoteB, { sendEmail: false, transport: null })).rejects.toMatchObject({ code: "not_found" });
    await expect(recordManualResponse(a.ctx, quoteB, "accepted", "")).rejects.toMatchObject({ code: "invalid_transition" });

    const untouched = (await getQuoteDetail(b.ctx, quoteB))!;
    expect(untouched.quotation).toMatchObject({ status: "draft", title: "Kitchen remodel" });
    expect(untouched.items).toHaveLength(2);
  });

  it("the member-facing document excludes internal notes", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    const json = JSON.stringify(quoteDetailToDocument(a.ctx, (await getQuoteDetail(a.ctx, id))!));
    expect(json).not.toContain("INTERNAL-");
  });
});

describe("unauthenticated Data API", () => {
  it("exposes no tables and no workflow functions to the publishable key alone", async () => {
    const anon = anonClient();
    for (const table of ["customers", "quotations", "quotation_items", "organizations", "quote_events", "follow_ups"] as const) {
      const r = await anon.from(table).select("*").limit(1);
      expect(r.data ?? [], table).toEqual([]);
      expect(r.error, table).not.toBeNull();
    }
    const respond = await anon.rpc("respond_to_quote", { p_token_hash: "f".repeat(64), p_action: "accepted", p_name: "Mallory" });
    expect(respond.error).not.toBeNull();
    const claim = await anon.rpc("claim_follow_ups", {});
    expect(claim.error).not.toBeNull();
  });
});

describe("public quote", () => {
  async function sentQuote() {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    await sendQuote(a.ctx, id, { sendEmail: false, transport: null });
    return { id, token: deriveQuoteToken(id) };
  }

  it("is served by token and never contains internal data", async () => {
    const { token } = await sentQuote();
    const result = (await getPublicQuote(token))!;
    expect(result.state).toBe("open");
    expect(result.document.quote.total).toBe("1620.00");
    expect(result.document.organization.name).toBe("Alpha Roofing");
    const json = JSON.stringify(result);
    expect(json).not.toContain("INTERNAL-QUOTE-NOTE");
    expect(json).not.toContain("INTERNAL-CUSTOMER-NOTE");
    expect(json).not.toContain(a.orgId);
    expect(json).not.toContain("555-0199");
  });

  it("is not served for drafts, unknown tokens, malformed tokens or raw ids", async () => {
    const draft = await saveQuote(a.ctx, null, quoteInput(customerA));
    expect(await getPublicQuote(deriveQuoteToken(draft))).toBeNull();
    expect(await getPublicQuote(deriveQuoteToken("00000000-0000-4000-8000-000000000000"))).toBeNull();
    expect(await getPublicQuote("not-a-token")).toBeNull();
    const { id } = await sentQuote();
    expect(await getPublicQuote(id)).toBeNull(); // the quote id is not the token
    const hash = (await admin.from("quotations").select("public_token_hash").eq("id", id).single()).data!.public_token_hash!;
    expect(await getPublicQuote(hash)).toBeNull(); // nor is the stored hash
  });

  it("records the first view, then accepts exactly once", async () => {
    const { id, token } = await sentQuote();
    await recordPublicView(token);
    await recordPublicView(token);
    expect((await getQuoteDetail(a.ctx, id))!.quotation.status).toBe("viewed");

    expect(await respondToPublicQuote(token, "accepted", "Casey Customer", "Go ahead")).toBe("accepted");
    expect(await respondToPublicQuote(token, "rejected", "Casey Customer", "")).toBe("already_responded");

    const detail = (await getQuoteDetail(a.ctx, id))!;
    expect(detail.quotation).toMatchObject({ status: "accepted", response_name: "Casey Customer", response_note: "Go ahead" });
    expect(detail.events.map((e) => [e.type, e.actor])).toEqual([
      ["created", "user"], ["sent", "user"], ["viewed", "customer"], ["accepted", "customer"],
    ]);
    expect((await getPublicQuote(token))!.state).toBe("accepted");
  });

  it("responding with a bad token finds nothing", async () => {
    expect(await respondToPublicQuote("x".repeat(43), "accepted", "Mallory", "")).toBe("not_found");
    expect(await respondToPublicQuote("../../etc/passwd", "accepted", "Mallory", "")).toBe("not_found");
  });

  it("rate limiting refuses calls over the limit", async () => {
    const key = `test:${Date.now()}:${Math.random()}`;
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await checkRateLimit(key, 3, 3600));
    expect(results).toEqual([true, true, true, false]);
    await admin.from("rate_limits").delete().eq("key", key);
  });
});

describe("email delivery and reminders", () => {
  const followUps = async (id: string) =>
    (await admin.from("follow_ups").select("*").eq("quotation_id", id).order("scheduled_for")).data!;
  const makeDue = (id: string) =>
    admin.from("follow_ups").update({ scheduled_for: new Date(Date.now() - 60_000).toISOString() }).eq("quotation_id", id).eq("status", "pending");

  it("sending emails the quote once, with the public link and a PDF", async () => {
    const mail = fakeTransport();
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    const result = await sendQuote(a.ctx, id, { sendEmail: true, transport: mail.transport });

    expect(result.email).toBe("sent");
    expect(result.publicUrl).toBe(`http://localhost:3000/q/${deriveQuoteToken(id)}`);
    expect(mail.sent).toHaveLength(1);
    const email = mail.sent[0];
    expect(email.to).toBe("casey@example.com");
    expect(email.subject).toMatch(/^Quote Q-\d{4} from Alpha Roofing$/);
    expect(email.html).toContain(result.publicUrl);
    expect(email.text).toContain(result.publicUrl);
    expect(email.html + email.text).not.toContain("INTERNAL-");
    expect(email.attachments?.[0].filename).toMatch(/^Quote-Q-\d{4}\.pdf$/);
    expect(email.attachments?.[0].content.subarray(0, 5).toString()).toBe("%PDF-");

    const rows = await followUps(id);
    expect(rows.map((r) => [r.kind, r.status])).toEqual([["delivery", "sent"], ["reminder", "pending"], ["reminder", "pending"]]);
    const events = (await getQuoteDetail(a.ctx, id))!.events.map((e) => e.type);
    expect(events).toContain("email_sent");
  });

  it("overlapping job runs send each reminder exactly once", async () => {
    const mail = fakeTransport();
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    await sendQuote(a.ctx, id, { sendEmail: true, transport: mail.transport });
    await makeDue(id);

    const summaries = await Promise.all(
      Array.from({ length: 6 }, () => processFollowUps({ transport: mail.transport, limit: 50 })),
    );
    const mine = mail.attempts.filter((e) => e.subject.startsWith("Reminder:") && e.html.includes(deriveQuoteToken(id)));
    expect(mine).toHaveLength(2); // two reminders, each attempted once across six runs
    expect(new Set(mine.map((e) => e.idempotencyKey)).size).toBe(2);
    expect(summaries.reduce((n, s) => n + s.failed, 0)).toBe(0);
    expect((await followUps(id)).map((r) => r.status)).toEqual(["sent", "sent", "sent"]);

    // Nothing left to send on the next run.
    const before = mail.attempts.length;
    await processFollowUps({ transport: mail.transport, limit: 50 });
    expect(mail.attempts.filter((e) => e.html.includes(deriveQuoteToken(id))).length).toBe(mine.length + 1); // + the delivery
    expect(mail.attempts.length).toBe(before);
  });

  it("a provider failure is logged and retried later, not reported as sent", async () => {
    const mail = fakeTransport({ failTimes: 1 });
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    const result = await sendQuote(a.ctx, id, { sendEmail: true, transport: mail.transport });
    expect(result.email).toBe("queued");
    expect(mail.sent).toHaveLength(0);

    let [delivery] = await followUps(id);
    expect(delivery).toMatchObject({ kind: "delivery", status: "pending", attempts: 1, last_error: "simulated provider outage" });
    expect((await getQuoteDetail(a.ctx, id))!.events.map((e) => e.type)).not.toContain("email_sent");

    // Backoff elapsed; the scheduled job retries and succeeds.
    await admin.from("follow_ups").update({ scheduled_for: new Date(Date.now() - 1000).toISOString() }).eq("id", delivery.id);
    await processFollowUps({ transport: mail.transport, onlyId: delivery.id });
    [delivery] = (await followUps(id)).filter((r) => r.kind === "delivery");
    expect(delivery).toMatchObject({ status: "sent", attempts: 2 });
    expect(mail.sent).toHaveLength(1);
  });

  it("no reminder goes out after the customer responds", async () => {
    const mail = fakeTransport();
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    await sendQuote(a.ctx, id, { sendEmail: true, transport: mail.transport });
    await respondToPublicQuote(deriveQuoteToken(id), "rejected", "Casey Customer", "");
    await admin.from("follow_ups").update({ scheduled_for: new Date(Date.now() - 60_000).toISOString() }).eq("quotation_id", id);

    await processFollowUps({ transport: mail.transport, limit: 50 });
    expect(mail.attempts.filter((e) => e.subject.startsWith("Reminder:") && e.html.includes(deriveQuoteToken(id)))).toHaveLength(0);
    expect((await followUps(id)).filter((r) => r.kind === "reminder").map((r) => r.status)).toEqual(["cancelled", "cancelled"]);
  });

  it("without an email provider nothing is claimed and nothing is marked sent", async () => {
    const id = await saveQuote(a.ctx, null, quoteInput(customerA));
    const result = await sendQuote(a.ctx, id, { sendEmail: true, transport: null });
    expect(result.email).toBe("not_configured");
    expect((await getQuoteDetail(a.ctx, id))!.quotation.status).toBe("sent"); // the link still works
    expect((await followUps(id)).filter((r) => r.kind === "delivery")).toEqual([]);

    const summary = await processFollowUps({ transport: null });
    expect(summary).toMatchObject({ status: "email_not_configured", claimed: 0, sent: 0 });
  });

  it("a customer without an email address gets a link but no email", async () => {
    const mail = fakeTransport();
    const noEmail = await createCustomer(a.ctx, customerInput({ name: "No Email", email: "" }));
    const id = await saveQuote(a.ctx, null, quoteInput(noEmail));
    const result = await sendQuote(a.ctx, id, { sendEmail: true, transport: mail.transport });
    expect(result.email).toBe("no_address");
    expect(mail.attempts).toHaveLength(0);
  });
});
