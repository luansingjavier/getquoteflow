import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import type { Database } from "@/lib/database.types";
import type { z } from "zod";
import type { customerSchema } from "@/lib/validation/customer";

/**
 * Customer data access. Every function takes the caller's OrgContext and
 * scopes by its organization id in addition to Row Level Security.
 */

export type Customer = Database["public"]["Tables"]["customers"]["Row"];
type CustomerInput = z.output<typeof customerSchema>;

export type CustomerFilter = { search?: string; archived?: boolean };

/**
 * Removes characters with meaning in PostgREST filter syntax or LIKE
 * patterns. Apostrophes are kept so names like "O'Brien" stay searchable.
 */
export function sanitizeSearch(term: string): string {
  return term.replace(/[%_,()"\\*:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export async function listCustomers(ctx: OrgContext, filter: CustomerFilter = {}) {
  let query = ctx.supabase
    .from("customers")
    .select("id, name, company, email, phone, city, archived_at, created_at")
    .eq("organization_id", ctx.organization.id)
    .order("name", { ascending: true })
    .limit(200);

  query = filter.archived
    ? query.not("archived_at", "is", null)
    : query.is("archived_at", null);

  const term = sanitizeSearch(filter.search ?? "");
  if (term) {
    const like = `%${term}%`;
    query = query.or(`name.ilike.${like},company.ilike.${like},email.ilike.${like},phone.ilike.${like}`);
  }

  const { data, error } = await query;
  if (error) throw new Error(`Failed to load customers: ${error.message}`);
  return data;
}

/** Active customers for pickers. */
export async function listCustomerOptions(ctx: OrgContext) {
  const { data, error } = await ctx.supabase
    .from("customers")
    .select("id, name, company, email")
    .eq("organization_id", ctx.organization.id)
    .is("archived_at", null)
    .order("name", { ascending: true })
    .limit(1000);
  if (error) throw new Error(`Failed to load customers: ${error.message}`);
  return data;
}

export async function getCustomer(ctx: OrgContext, id: string): Promise<Customer | null> {
  const { data, error } = await ctx.supabase
    .from("customers")
    .select("*")
    .eq("organization_id", ctx.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load customer: ${error.message}`);
  return data;
}

function toRow(input: CustomerInput) {
  return {
    name: input.name,
    company: input.company,
    email: input.email,
    phone: input.phone,
    address_line1: input.addressLine1,
    address_line2: input.addressLine2,
    city: input.city,
    region: input.region,
    postal_code: input.postalCode,
    country: input.country,
    notes: input.notes,
  };
}

export async function createCustomer(ctx: OrgContext, input: CustomerInput): Promise<string> {
  const { data, error } = await ctx.supabase
    .from("customers")
    .insert({ ...toRow(input), organization_id: ctx.organization.id })
    .select("id")
    .single();
  if (error) throw new Error(`Failed to create customer: ${error.message}`);
  return data.id;
}

/** Returns false when the customer does not exist in this organization. */
export async function updateCustomer(ctx: OrgContext, id: string, input: CustomerInput): Promise<boolean> {
  const { data, error } = await ctx.supabase
    .from("customers")
    .update(toRow(input))
    .eq("organization_id", ctx.organization.id)
    .eq("id", id)
    .select("id");
  if (error) throw new Error(`Failed to update customer: ${error.message}`);
  return data.length === 1;
}

export async function setCustomerArchived(ctx: OrgContext, id: string, archived: boolean): Promise<boolean> {
  const { data, error } = await ctx.supabase
    .from("customers")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("organization_id", ctx.organization.id)
    .eq("id", id)
    .select("id");
  if (error) throw new Error(`Failed to update customer: ${error.message}`);
  return data.length === 1;
}

export type DeleteCustomerResult = "deleted" | "not_found" | "has_quotes";

/** Hard delete, allowed only for a customer with no quotations. */
export async function deleteCustomer(ctx: OrgContext, id: string): Promise<DeleteCustomerResult> {
  const { data, error } = await ctx.supabase
    .from("customers")
    .delete()
    .eq("organization_id", ctx.organization.id)
    .eq("id", id)
    .select("id");
  if (error) {
    if (error.code === "23503") return "has_quotes";
    throw new Error(`Failed to delete customer: ${error.message}`);
  }
  return data.length === 1 ? "deleted" : "not_found";
}

export async function listCustomerQuotes(ctx: OrgContext, customerId: string) {
  const { data, error } = await ctx.supabase
    .from("quotations")
    .select("id, number, title, status, total, currency, issue_date, expiry_date")
    .eq("organization_id", ctx.organization.id)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`Failed to load quotations: ${error.message}`);
  return data;
}
