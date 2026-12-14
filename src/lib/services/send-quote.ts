import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { deriveQuoteToken, hashQuoteToken } from "@/lib/domain/tokens";
import type { EmailTransport } from "@/lib/email/transport";
import { resendTransport } from "@/lib/email/transport";
import { appUrl } from "@/lib/env";
import { processFollowUps } from "@/lib/services/follow-ups";
import { toQuoteError } from "@/lib/services/quotes";

export type SendEmailOutcome =
  | "sent"
  | "queued" // the first attempt failed; it will be retried by the scheduled job
  | "failed"
  | "not_requested"
  | "not_configured"
  | "no_address";

export type SendQuoteResult = { publicUrl: string; email: SendEmailOutcome };

/**
 * Sends a draft: fixes its public link, moves it to "sent", schedules
 * reminders, and (optionally) emails it to the customer right away.
 */
export async function sendQuote(
  ctx: OrgContext,
  id: string,
  options: { sendEmail: boolean; transport?: EmailTransport | null },
): Promise<SendQuoteResult> {
  const transport = options.transport === undefined ? resendTransport() : options.transport;
  const wantEmail = options.sendEmail && transport !== null;

  const token = deriveQuoteToken(id);
  const { data: deliveryId, error } = await ctx.supabase.rpc("send_quotation", {
    p_quotation_id: id,
    p_token_hash: hashQuoteToken(token),
    p_send_email: wantEmail,
  });
  if (error) throw toQuoteError(error);

  const publicUrl = `${appUrl()}/q/${token}`;
  if (!options.sendEmail) return { publicUrl, email: "not_requested" };
  if (!transport) return { publicUrl, email: "not_configured" };
  if (!deliveryId) return { publicUrl, email: "no_address" };

  try {
    const summary = await processFollowUps({ onlyId: deliveryId, limit: 1, transport });
    if (summary.sent === 1) return { publicUrl, email: "sent" };
    if (summary.retrying === 1) return { publicUrl, email: "queued" };
    // Not claimed here means the scheduled job picked it up first.
    if (summary.claimed === 0) return { publicUrl, email: "queued" };
    return { publicUrl, email: "failed" };
  } catch (e) {
    console.error(`[send-quote] delivery for ${id} could not be processed: ${e instanceof Error ? e.message : e}`);
    return { publicUrl, email: "queued" };
  }
}
