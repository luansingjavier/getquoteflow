"use server";

import { redirect } from "next/navigation";
import { fail, ok, validationFailure, type ActionResult } from "@/lib/action-result";
import { getOrgContextForAction } from "@/lib/auth/session";
import {
  createCustomer, deleteCustomer, setCustomerArchived, updateCustomer,
} from "@/lib/services/customers";
import { customerSchema, uuidSchema } from "@/lib/validation/customer";

const SESSION_EXPIRED = "Your session has expired. Please sign in again.";
const NOT_FOUND = "That customer no longer exists.";

export async function createCustomerAction(input: unknown): Promise<ActionResult | void> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const id = await createCustomer(ctx, parsed.data);
  redirect(`/customers/${id}`);
}

export async function updateCustomerAction(id: unknown, input: unknown): Promise<ActionResult | void> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) return fail(NOT_FOUND);
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const updated = await updateCustomer(ctx, parsedId.data, parsed.data);
  if (!updated) return fail(NOT_FOUND);
  redirect(`/customers/${parsedId.data}`);
}

export async function archiveCustomerAction(id: unknown, archived: boolean): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) return fail(NOT_FOUND);

  const updated = await setCustomerArchived(ctx, parsedId.data, archived === true);
  if (!updated) return fail(NOT_FOUND);
  return ok(undefined, archived ? "Customer archived." : "Customer restored.");
}

export async function deleteCustomerAction(id: unknown): Promise<ActionResult | void> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) return fail(NOT_FOUND);

  const result = await deleteCustomer(ctx, parsedId.data);
  if (result === "has_quotes") {
    return fail("This customer has quotations, so it cannot be deleted. Archive it instead.");
  }
  if (result === "not_found") return fail(NOT_FOUND);
  redirect("/customers");
}
