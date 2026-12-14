import "server-only";
import { deriveQuoteToken, hashQuoteToken, isWellFormedToken } from "@/lib/domain/tokens";
import { toQuoteDocument, type QuoteDocument } from "@/lib/domain/quote-document";
import { isPastExpiry, type QuoteStatus } from "@/lib/domain/quote-status";
import { appUrl } from "@/lib/env";
import { logoPublicUrl } from "@/lib/services/logo";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";

/**
 * Everything the unauthenticated quote page needs. Runs with the service
 * role, so it is deliberately narrow:
 *   - a quote is reachable ONLY by the hash of its link token
 *   - only an explicit allow-list of columns is selected
 *   - draft quotes are never served
 */

export type PublicQuoteState = "open" | "accepted" | "rejected" | "expired";

export type PublicQuote = {
  document: QuoteDocument;
  state: PublicQuoteState;
};

/** Explicit allow-list. Internal notes and ids are intentionally absent. */
const QUOTE_COLUMNS = `
  id, number, title, status, issue_date, expiry_date, currency, notes, terms,
  discount_type, discount_value, subtotal, discount_total, tax_total, total,
  responded_at, response_name,
  customers ( name, company, email, address_line1, address_line2, city, region, postal_code, country ),
  organizations ( name, email, phone, address_line1, address_line2, city, region, postal_code, country, logo_path ),
  quotation_items ( position, description, quantity, unit, unit_price, discount_percent, tax_rate, line_total )
` as const;

export function publicQuoteUrl(quotationId: string): string {
  return `${appUrl()}/q/${deriveQuoteToken(quotationId)}`;
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function stateOf(status: QuoteStatus, expiryDate: string | null): PublicQuoteState {
  if (status === "accepted" || status === "rejected") return status;
  if (status === "expired" || isPastExpiry(expiryDate, todayUtc())) return "expired";
  return "open";
}

export async function getPublicQuote(
  token: string,
  admin: AdminClient = createAdminClient(),
): Promise<PublicQuote | null> {
  if (!isWellFormedToken(token)) return null;

  const { data, error } = await admin
    .from("quotations")
    .select(QUOTE_COLUMNS)
    .eq("public_token_hash", hashQuoteToken(token))
    .maybeSingle();
  if (error) throw new Error(`Failed to load quote: ${error.message}`);
  if (!data || !data.customers || !data.organizations) return null;
  if (data.status === "draft") return null;

  const { customers, organizations, quotation_items, ...quotation } = data;
  return {
    document: toQuoteDocument({
      organization: organizations,
      customer: customers,
      quotation,
      items: quotation_items ?? [],
      logoUrl: logoPublicUrl(organizations.logo_path),
    }),
    state: stateOf(data.status, data.expiry_date),
  };
}

/** Marks the first customer view (sent -> viewed). Safe to call on every load. */
export async function recordPublicView(token: string, admin: AdminClient = createAdminClient()): Promise<void> {
  if (!isWellFormedToken(token)) return;
  const { error } = await admin.rpc("record_quote_view", { p_token_hash: hashQuoteToken(token) });
  if (error) throw new Error(`Failed to record view: ${error.message}`);
}

export type RespondResult = "accepted" | "rejected" | "not_found" | "not_open" | "expired" | "already_responded";

export async function respondToPublicQuote(
  token: string,
  action: "accepted" | "rejected",
  name: string,
  note: string,
  admin: AdminClient = createAdminClient(),
): Promise<RespondResult> {
  if (!isWellFormedToken(token)) return "not_found";
  const { data, error } = await admin.rpc("respond_to_quote", {
    p_token_hash: hashQuoteToken(token),
    p_action: action,
    p_name: name,
    p_note: note,
  });
  if (error) throw new Error(`Failed to record response: ${error.message}`);
  return data as RespondResult;
}

/** True when the caller is within the limit. Fails closed on error. */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  admin: AdminClient = createAdminClient(),
): Promise<boolean> {
  const { data, error } = await admin.rpc("check_rate_limit", {
    p_key: key,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) return false;
  return data === true;
}
