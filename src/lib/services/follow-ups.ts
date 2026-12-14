import "server-only";
import { deliveryEmail, reminderEmail } from "@/lib/email/templates";
import { resendTransport, type EmailTransport } from "@/lib/email/transport";
import { deriveQuoteToken, hashQuoteToken } from "@/lib/domain/tokens";
import { toQuoteDocument } from "@/lib/domain/quote-document";
import { appUrl } from "@/lib/env";
import { quotePdfFilename, renderQuotePdf } from "@/lib/pdf/quote-pdf";
import { logoPublicUrl } from "@/lib/services/logo";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";

/**
 * Sends due follow-up emails (quote delivery + reminders).
 *
 * Duplicate protection, in layers:
 *   1. claim_follow_ups() hands each row to exactly one caller (SKIP LOCKED +
 *      atomic status flip), so overlapping runs never share a row.
 *   2. Each send carries an idempotency key derived from the follow-up id, so
 *      even a row reclaimed after a crash cannot produce a second email.
 *   3. complete_follow_up() only updates a row that is still "processing".
 */

export type ProcessSummary = {
  status: "ok" | "email_not_configured";
  claimed: number;
  sent: number;
  retrying: number;
  failed: number;
  cancelled: number;
};

const EMPTY: ProcessSummary = { status: "ok", claimed: 0, sent: 0, retrying: 0, failed: 0, cancelled: 0 };

export async function processFollowUps(options: {
  limit?: number;
  onlyId?: string;
  transport?: EmailTransport | null;
  admin?: AdminClient;
} = {}): Promise<ProcessSummary> {
  const transport = options.transport === undefined ? resendTransport() : options.transport;
  // Without a provider nothing is claimed: rows stay pending rather than
  // burning their attempts, and nothing is reported as sent.
  if (!transport) return { ...EMPTY, status: "email_not_configured" };

  const admin = options.admin ?? createAdminClient();
  const { data: claimed, error } = await admin.rpc("claim_follow_ups", {
    p_limit: options.limit ?? 25,
    // The generated type omits null, which the function accepts as "any".
    p_only_id: (options.onlyId ?? null) as string,
  });
  if (error) throw new Error(`Failed to claim follow-ups: ${error.message}`);

  const summary: ProcessSummary = { ...EMPTY, claimed: claimed.length };

  for (const followUp of claimed) {
    let messageId: string | null = null;
    let failure: string | null = null;
    try {
      messageId = await sendOne(admin, transport, followUp);
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }

    const { data: status, error: completeError } = await admin.rpc("complete_follow_up", {
      p_id: followUp.id,
      p_success: failure === null,
      p_message_id: messageId as string,
      p_error: failure as string,
    });
    if (completeError) {
      // The row stays "processing" and is reclaimed after the lock timeout;
      // the idempotency key prevents a duplicate email.
      console.error(`[follow-ups] could not record result for ${followUp.id}: ${completeError.message}`);
      summary.failed += 1;
      continue;
    }
    if (status === "sent") summary.sent += 1;
    else if (status === "pending") summary.retrying += 1;
    else if (status === "cancelled") summary.cancelled += 1;
    else summary.failed += 1;

    if (failure) {
      console.error(`[follow-ups] ${followUp.kind} ${followUp.id} for quotation ${followUp.quotation_id} failed (attempt ${followUp.attempts}): ${failure}`);
    }
  }

  return summary;
}

type ClaimedFollowUp = { id: string; kind: "delivery" | "reminder"; quotation_id: string; organization_id: string };

async function sendOne(admin: AdminClient, transport: EmailTransport, followUp: ClaimedFollowUp): Promise<string> {
  const { data: quote, error } = await admin
    .from("quotations")
    .select(`
      id, number, title, status, issue_date, expiry_date, currency, notes, terms,
      discount_type, discount_value, subtotal, discount_total, tax_total, total,
      responded_at, response_name, public_token_hash,
      customers ( name, company, email, address_line1, address_line2, city, region, postal_code, country ),
      organizations ( name, email, phone, address_line1, address_line2, city, region, postal_code, country, logo_path ),
      quotation_items ( position, description, quantity, unit, unit_price, discount_percent, tax_rate, line_total )
    `)
    .eq("id", followUp.quotation_id)
    .eq("organization_id", followUp.organization_id)
    .maybeSingle();
  if (error) throw new Error(`could not load quotation: ${error.message}`);
  if (!quote || !quote.customers || !quote.organizations) throw new Error("quotation not found");
  if (quote.status !== "sent" && quote.status !== "viewed") {
    throw new Error(`quotation is ${quote.status}; no email sent`);
  }
  const to = quote.customers.email.trim();
  if (!to) throw new Error("customer has no email address");

  const token = deriveQuoteToken(quote.id);
  if (hashQuoteToken(token) !== quote.public_token_hash) {
    // The secret was rotated after this quote was sent; the link would 404.
    throw new Error("public link token does not match (was QUOTE_TOKEN_SECRET rotated?)");
  }
  const publicUrl = `${appUrl()}/q/${token}`;

  const { customers, organizations, quotation_items, ...quotation } = quote;
  const document = toQuoteDocument({
    organization: organizations,
    customer: customers,
    quotation,
    items: quotation_items ?? [],
    logoUrl: logoPublicUrl(organizations.logo_path),
  });

  const content = followUp.kind === "delivery" ? deliveryEmail(document, publicUrl) : reminderEmail(document, publicUrl);
  const attachments =
    followUp.kind === "delivery"
      ? [{ filename: quotePdfFilename(document), content: await renderQuotePdf(document, publicUrl) }]
      : undefined;

  const result = await transport.send({
    to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    replyTo: organizations.email || undefined,
    fromName: organizations.name,
    attachments,
    idempotencyKey: `quoteflow-follow-up-${followUp.id}`,
  });
  return result.id;
}
