"use server";

import { fail, ok, validationFailure, type ActionResult } from "@/lib/action-result";
import { hashQuoteToken, isWellFormedToken } from "@/lib/domain/tokens";
import { checkRateLimit, respondToPublicQuote } from "@/lib/services/public-quote";
import { clientIp } from "@/lib/services/request";
import { publicResponseSchema } from "@/lib/validation/quote";

const UNAVAILABLE = "This quote is not available.";

/** Customer accepts or declines a quote. No account; authorised by the link token. */
export async function respondToQuoteAction(
  token: unknown,
  input: unknown,
): Promise<ActionResult<{ state: "accepted" | "rejected" }>> {
  if (typeof token !== "string" || !isWellFormedToken(token)) return fail(UNAVAILABLE);

  const ip = await clientIp();
  const [ipAllowed, tokenAllowed] = await Promise.all([
    checkRateLimit(`respond:ip:${ip}`, 10, 600),
    // Keyed by the hash so the token itself is never written to the database.
    checkRateLimit(`respond:quote:${hashQuoteToken(token).slice(0, 32)}`, 8, 3600),
  ]);
  if (!ipAllowed || !tokenAllowed) {
    return fail("Too many attempts. Please wait a few minutes and try again.");
  }

  const parsed = publicResponseSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const result = await respondToPublicQuote(token, parsed.data.action, parsed.data.name, parsed.data.note);
  switch (result) {
    case "accepted":
    case "rejected":
      return ok({ state: result });
    case "already_responded":
      return fail("A response has already been recorded for this quote.");
    case "expired":
      return fail("This quote has expired and can no longer be accepted. Please contact the business for an updated quote.");
    default:
      return fail(UNAVAILABLE);
  }
}
