"use server";

import { redirect } from "next/navigation";
import { fail, validationFailure, type ActionResult } from "@/lib/action-result";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { organizationProfileSchema } from "@/lib/validation/organization";

export async function createOrganizationAction(input: unknown): Promise<ActionResult | void> {
  const user = await getSessionUser();
  if (!user) return fail("Your session has expired. Please sign in again.");

  const parsed = organizationProfileSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const v = parsed.data;

  const supabase = await createClient();
  // The owner membership is created inside the function from auth.uid().
  const { error } = await supabase.rpc("create_organization", {
    p_name: v.name,
    p_email: v.email,
    p_phone: v.phone,
    p_address_line1: v.addressLine1,
    p_address_line2: v.addressLine2,
    p_city: v.city,
    p_region: v.region,
    p_postal_code: v.postalCode,
    p_country: v.country,
    p_currency: v.currency,
    p_default_tax_rate: Number(v.defaultTaxRate),
  });

  if (error) {
    if (error.code === "23505") redirect("/dashboard"); // already onboarded
    return fail("We could not create your workspace. Please try again.");
  }
  redirect("/dashboard");
}
