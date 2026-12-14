"use server";

import { redirect } from "next/navigation";
import { fail, ok, validationFailure, type ActionResult } from "@/lib/action-result";
import { getOrgContextForAction } from "@/lib/auth/session";
import {
  deleteDraft, duplicateQuote, QuoteError, quoteErrorMessage, recordManualResponse, saveQuote,
} from "@/lib/services/quotes";
import { sendQuote, type SendQuoteResult } from "@/lib/services/send-quote";
import { uuidSchema } from "@/lib/validation/customer";
import { manualResponseSchema, quoteSchema } from "@/lib/validation/quote";

const SESSION_EXPIRED = "Your session has expired. Please sign in again.";
const NOT_FOUND = "That quote no longer exists.";

/** Known domain errors become messages; anything else is rethrown (and logged by Next.js). */
function handled(error: unknown): { ok: false; error: string } {
  if (error instanceof QuoteError) {
    if (error.code === "unknown") console.error("[quotes] unexpected database error:", error.message);
    return fail(quoteErrorMessage(error));
  }
  throw error;
}

export async function saveQuoteAction(id: string | null, input: unknown): Promise<ActionResult | void> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (id !== null && !uuidSchema.safeParse(id).success) return fail(NOT_FOUND);
  const parsed = quoteSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  let savedId: string;
  try {
    savedId = await saveQuote(ctx, id, parsed.data);
  } catch (e) {
    const result = handled(e);
    if (e instanceof QuoteError && e.code === "invalid_customer") {
      return fail(result.error, { customerId: "Choose a customer from your list" });
    }
    return result;
  }
  redirect(`/quotes/${savedId}`);
}

export async function deleteQuoteAction(id: unknown): Promise<ActionResult | void> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) return fail(NOT_FOUND);

  let deleted: boolean;
  try {
    deleted = await deleteDraft(ctx, parsedId.data);
  } catch (e) {
    return handled(e);
  }
  if (!deleted) return fail("Only draft quotes can be deleted.");
  redirect("/quotes");
}

export async function duplicateQuoteAction(id: unknown): Promise<ActionResult | void> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) return fail(NOT_FOUND);

  let newId: string;
  try {
    newId = await duplicateQuote(ctx, parsedId.data);
  } catch (e) {
    return handled(e);
  }
  redirect(`/quotes/${newId}/edit`);
}

export async function sendQuoteAction(id: unknown, sendEmail: boolean): Promise<ActionResult<SendQuoteResult>> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) return fail(NOT_FOUND);

  try {
    const result = await sendQuote(ctx, parsedId.data, { sendEmail: sendEmail === true });
    return ok(result);
  } catch (e) {
    return handled(e);
  }
}

export async function recordResponseAction(id: unknown, input: unknown): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) return fail(NOT_FOUND);
  const parsed = manualResponseSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  try {
    await recordManualResponse(ctx, parsedId.data, parsed.data.status, parsed.data.note);
  } catch (e) {
    return handled(e);
  }
  return ok(undefined, parsed.data.status === "accepted" ? "Quote marked as accepted." : "Quote marked as rejected.");
}
