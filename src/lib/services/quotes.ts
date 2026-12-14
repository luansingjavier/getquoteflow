import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import type { OrgContext } from "@/lib/auth/session";
import type { Database } from "@/lib/database.types";
import { toQuoteDocument, type QuoteDocument } from "@/lib/domain/quote-document";
import { isQuoteStatus, type QuoteStatus } from "@/lib/domain/quote-status";
import { sanitizeSearch } from "@/lib/services/customers";
import { logoPublicUrl } from "@/lib/services/logo";
import type { QuoteInput } from "@/lib/validation/quote";

/**
 * Quotation data access for signed-in members. Every function takes the
 * caller's OrgContext and scopes by its organization id on top of RLS.
 * Totals, numbering and status rules are enforced by the database.
 */

export type Quotation = Database["public"]["Tables"]["quotations"]["Row"];
export type QuotationItem = Database["public"]["Tables"]["quotation_items"]["Row"];
export type QuoteEvent = Database["public"]["Tables"]["quote_events"]["Row"];
export type FollowUp = Database["public"]["Tables"]["follow_ups"]["Row"];

export type QuoteErrorCode =
  | "not_found"
  | "quote_limit_reached"
  | "quote_not_editable"
  | "invalid_transition"
  | "quote_empty"
  | "quote_expired"
  | "invalid_customer"
  | "unknown";

export class QuoteError extends Error {
  constructor(public readonly code: QuoteErrorCode, message?: string) {
    super(message ?? code);
    this.name = "QuoteError";
  }
}

const QUOTE_ERROR_MESSAGES: Record<QuoteErrorCode, string> = {
  not_found: "That quote no longer exists.",
  quote_limit_reached: "You have reached this month's quote limit for your plan.",
  quote_not_editable: "This quote has already been sent and can no longer be edited.",
  invalid_transition: "This quote's status has changed. Refresh the page and try again.",
  quote_empty: "Add at least one line item before sending.",
  quote_expired: "The expiry date is in the past. Update it before sending.",
  invalid_customer: "Choose a customer from your list.",
  unknown: "Something went wrong. Please try again.",
};

export function quoteErrorMessage(error: unknown): string {
  return QUOTE_ERROR_MESSAGES[error instanceof QuoteError ? error.code : "unknown"];
}

/** Maps a database error to a domain error using the hint set by our SQL. */
export function toQuoteError(error: PostgrestError): QuoteError {
  const hint = error.hint as QuoteErrorCode | undefined;
  if (hint && hint in QUOTE_ERROR_MESSAGES) return new QuoteError(hint, error.message);
  if (error.code === "23503") return new QuoteError("invalid_customer", error.message);
  if (/expiry date is in the past/.test(error.message)) return new QuoteError("quote_expired", error.message);
  return new QuoteError("unknown", error.message);
}

export type QuoteListFilter = { status?: string; search?: string };

export async function listQuotes(ctx: OrgContext, filter: QuoteListFilter = {}) {
  let query = ctx.supabase
    .from("quotations")
    .select("id, number, title, status, total, currency, issue_date, expiry_date, sent_at, customers!inner(id, name)")
    .eq("organization_id", ctx.organization.id)
    .order("created_at", { ascending: false })
    .limit(200);

  if (isQuoteStatus(filter.status)) query = query.eq("status", filter.status);

  const term = sanitizeSearch(filter.search ?? "");
  if (term) {
    // Match the quote number or title here; customer name via the embedded filter below.
    const like = `%${term}%`;
    const { data: customerMatches } = await ctx.supabase
      .from("customers")
      .select("id")
      .eq("organization_id", ctx.organization.id)
      .ilike("name", like)
      .limit(200);
    const ids = (customerMatches ?? []).map((c) => c.id);
    const clauses = [`number.ilike.${like}`, `title.ilike.${like}`];
    if (ids.length) clauses.push(`customer_id.in.(${ids.join(",")})`);
    query = query.or(clauses.join(","));
  }

  const { data, error } = await query;
  if (error) throw new Error(`Failed to load quotations: ${error.message}`);
  return data;
}

export async function getQuoteDetail(ctx: OrgContext, id: string) {
  const { data: quotation, error } = await ctx.supabase
    .from("quotations")
    .select("*, customers(*)")
    .eq("organization_id", ctx.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load quotation: ${error.message}`);
  if (!quotation || !quotation.customers) return null;

  const [items, events, followUps] = await Promise.all([
    ctx.supabase.from("quotation_items").select("*").eq("quotation_id", id).eq("organization_id", ctx.organization.id).order("position"),
    ctx.supabase.from("quote_events").select("*").eq("quotation_id", id).eq("organization_id", ctx.organization.id).order("created_at"),
    ctx.supabase.from("follow_ups").select("*").eq("quotation_id", id).eq("organization_id", ctx.organization.id).order("scheduled_for"),
  ]);
  for (const r of [items, events, followUps]) {
    if (r.error) throw new Error(`Failed to load quotation: ${r.error.message}`);
  }

  const { customers: customer, ...quote } = quotation;
  return {
    quotation: quote as Quotation,
    customer,
    items: items.data ?? [],
    events: events.data ?? [],
    followUps: followUps.data ?? [],
  };
}

export type QuoteDetail = NonNullable<Awaited<ReturnType<typeof getQuoteDetail>>>;

/** Customer-facing document for the PDF, built from a member's own quote. */
export function quoteDetailToDocument(ctx: OrgContext, detail: QuoteDetail): QuoteDocument {
  return toQuoteDocument({
    organization: ctx.organization,
    customer: detail.customer,
    quotation: detail.quotation,
    items: detail.items,
    logoUrl: logoPublicUrl(ctx.organization.logo_path),
  });
}

function toPayload(input: QuoteInput) {
  return {
    quote: {
      customer_id: input.customerId,
      title: input.title,
      issue_date: input.issueDate,
      expiry_date: input.expiryDate || null,
      notes: input.notes,
      terms: input.terms,
      internal_notes: input.internalNotes,
      discount_type: input.discountType,
      discount_value: input.discountType === "none" ? "0" : input.discountValue,
    },
    items: input.items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      unit_price: item.unitPrice,
      discount_percent: item.discountPercent,
      tax_rate: item.taxRate,
    })),
  };
}

/** Creates (id = null) or updates a draft atomically. Returns the quote id. */
export async function saveQuote(ctx: OrgContext, id: string | null, input: QuoteInput): Promise<string> {
  const payload = toPayload(input);
  const { data, error } = await ctx.supabase.rpc("save_quotation", {
    p_organization_id: ctx.organization.id,
    // The generated type marks this as non-null, but the function accepts null for "create".
    p_quotation_id: id as string,
    p_quote: payload.quote,
    p_items: payload.items,
  });
  if (error) throw toQuoteError(error);
  return data;
}

export async function deleteDraft(ctx: OrgContext, id: string): Promise<boolean> {
  const { data, error } = await ctx.supabase
    .from("quotations")
    .delete()
    .eq("organization_id", ctx.organization.id)
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) throw toQuoteError(error);
  return data.length === 1;
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Copies a quote (any status) into a new draft dated today. */
export async function duplicateQuote(ctx: OrgContext, id: string): Promise<string> {
  const detail = await getQuoteDetail(ctx, id);
  if (!detail) throw new QuoteError("not_found");
  const q = detail.quotation;
  const today = todayUtc();
  const { data, error } = await ctx.supabase.rpc("save_quotation", {
    p_organization_id: ctx.organization.id,
    p_quotation_id: null as unknown as string,
    p_quote: {
      customer_id: q.customer_id,
      title: q.title,
      issue_date: today,
      expiry_date: addDays(today, ctx.organization.default_validity_days),
      notes: q.notes,
      terms: q.terms,
      internal_notes: q.internal_notes,
      discount_type: q.discount_type,
      discount_value: String(q.discount_value),
    },
    p_items: detail.items.map((i) => ({
      description: i.description,
      quantity: String(i.quantity),
      unit: i.unit,
      unit_price: String(i.unit_price),
      discount_percent: String(i.discount_percent),
      tax_rate: String(i.tax_rate),
    })),
  });
  if (error) throw toQuoteError(error);
  return data;
}

/** A member records a response received outside the app (phone, in person). */
export async function recordManualResponse(
  ctx: OrgContext,
  id: string,
  status: Extract<QuoteStatus, "accepted" | "rejected">,
  note: string,
): Promise<void> {
  const { data, error } = await ctx.supabase
    .from("quotations")
    // No name: it was recorded by the team, not typed by the customer.
    .update({ status, response_name: note || null })
    .eq("organization_id", ctx.organization.id)
    .eq("id", id)
    .in("status", ["sent", "viewed"])
    .select("id");
  if (error) throw toQuoteError(error);
  if (data.length !== 1) throw new QuoteError("invalid_transition");
}
