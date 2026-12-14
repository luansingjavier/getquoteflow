import "server-only";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { OrgContext } from "@/lib/auth/session";
import { detectImageType, MAX_LOGO_BYTES } from "@/lib/domain/image";
import type { organizationProfileSchema, quoteSettingsSchema } from "@/lib/validation/organization";

/**
 * Organization settings, team and subscription data access. Writes rely on
 * RLS for the role check (owners/admins for settings, owners for the team);
 * "0 rows updated" therefore means "not allowed or not found".
 */

export async function updateOrganizationProfile(
  ctx: OrgContext,
  input: z.output<typeof organizationProfileSchema>,
): Promise<boolean> {
  const { data, error } = await ctx.supabase
    .from("organizations")
    .update({
      name: input.name,
      email: input.email,
      phone: input.phone,
      address_line1: input.addressLine1,
      address_line2: input.addressLine2,
      city: input.city,
      region: input.region,
      postal_code: input.postalCode,
      country: input.country,
      currency: input.currency,
      default_tax_rate: Number(input.defaultTaxRate),
    })
    .eq("id", ctx.organization.id)
    .select("id");
  if (error) throw new Error(`Failed to update business profile: ${error.message}`);
  return data.length === 1;
}

export async function updateQuoteSettings(
  ctx: OrgContext,
  input: z.output<typeof quoteSettingsSchema>,
): Promise<boolean> {
  const { data, error } = await ctx.supabase
    .from("organizations")
    .update({
      quote_prefix: input.quotePrefix,
      next_quote_number: input.nextQuoteNumber,
      default_validity_days: input.defaultValidityDays,
      default_terms: input.defaultTerms,
      reminders_enabled: input.remindersEnabled,
      reminder_days: input.reminderDays,
    })
    .eq("id", ctx.organization.id)
    .select("id");
  if (error) throw new Error(`Failed to update quote settings: ${error.message}`);
  return data.length === 1;
}

export type LogoResult = "ok" | "too_large" | "unsupported_type" | "forbidden";

/** Validates by content (magic bytes) and size, then stores under "<org id>/". */
export async function uploadLogo(ctx: OrgContext, bytes: Uint8Array): Promise<LogoResult> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_LOGO_BYTES) return "too_large";
  const type = detectImageType(bytes);
  if (!type) return "unsupported_type";

  const path = `${ctx.organization.id}/logo-${randomUUID()}.${type.extension}`;
  const upload = await ctx.supabase.storage.from("logos").upload(path, bytes, {
    contentType: type.mime,
    cacheControl: "31536000",
    upsert: false,
  });
  if (upload.error) {
    // Storage RLS refuses writes from non-admins and to other organizations' folders.
    if (/row-level security|unauthorized|not authorized/i.test(upload.error.message)) return "forbidden";
    throw new Error(`Failed to upload logo: ${upload.error.message}`);
  }

  const previous = ctx.organization.logo_path;
  const { data, error } = await ctx.supabase
    .from("organizations")
    .update({ logo_path: path })
    .eq("id", ctx.organization.id)
    .select("id");
  if (error || data.length !== 1) {
    await ctx.supabase.storage.from("logos").remove([path]);
    if (error) throw new Error(`Failed to save logo: ${error.message}`);
    return "forbidden";
  }
  if (previous && previous.startsWith(`${ctx.organization.id}/`)) {
    await ctx.supabase.storage.from("logos").remove([previous]);
  }
  return "ok";
}

export async function removeLogo(ctx: OrgContext): Promise<boolean> {
  const previous = ctx.organization.logo_path;
  const { data, error } = await ctx.supabase
    .from("organizations")
    .update({ logo_path: null })
    .eq("id", ctx.organization.id)
    .select("id");
  if (error) throw new Error(`Failed to remove logo: ${error.message}`);
  if (data.length !== 1) return false;
  if (previous && previous.startsWith(`${ctx.organization.id}/`)) {
    await ctx.supabase.storage.from("logos").remove([previous]);
  }
  return true;
}

export type TeamMember = {
  membershipId: string;
  userId: string;
  role: "owner" | "admin" | "member";
  name: string;
  email: string;
};

export async function listMembers(ctx: OrgContext): Promise<TeamMember[]> {
  const { data: memberships, error } = await ctx.supabase
    .from("memberships")
    .select("id, user_id, role, created_at")
    .eq("organization_id", ctx.organization.id)
    .eq("status", "active")
    .order("created_at", { ascending: true });
  if (error) throw new Error(`Failed to load team: ${error.message}`);

  const { data: profiles, error: profileError } = await ctx.supabase
    .from("profiles")
    .select("id, full_name, email")
    .in("id", memberships.map((m) => m.user_id));
  if (profileError) throw new Error(`Failed to load team: ${profileError.message}`);
  const byId = new Map(profiles.map((p) => [p.id, p]));

  return memberships.map((m) => ({
    membershipId: m.id,
    userId: m.user_id,
    role: m.role,
    name: byId.get(m.user_id)?.full_name ?? "",
    email: byId.get(m.user_id)?.email ?? "",
  }));
}

export type AddMemberResult = "added" | "user_not_found" | "already_member" | "seat_limit_reached" | "forbidden";

export async function addMember(ctx: OrgContext, email: string, role: "admin" | "member"): Promise<AddMemberResult> {
  const { error } = await ctx.supabase.rpc("add_member_by_email", {
    p_org: ctx.organization.id,
    p_email: email,
    p_role: role,
  });
  if (!error) return "added";
  const hint = error.hint as AddMemberResult | undefined;
  if (hint === "user_not_found" || hint === "already_member" || hint === "seat_limit_reached" || hint === "forbidden") {
    return hint;
  }
  // Unique index: the user became a member of a workspace in the meantime.
  if (error.code === "23505") return "already_member";
  throw new Error(`Failed to add team member: ${error.message}`);
}

export type MemberChangeResult = "ok" | "not_allowed" | "last_owner";

async function changeMember(
  ctx: OrgContext,
  membershipId: string,
  change: { role: "admin" | "member" } | { status: "removed" },
): Promise<MemberChangeResult> {
  const { data, error } = await ctx.supabase
    .from("memberships")
    .update(change)
    .eq("organization_id", ctx.organization.id)
    .eq("id", membershipId)
    .select("id");
  if (error) {
    if (/at least one active owner/.test(error.message)) return "last_owner";
    throw new Error(`Failed to update team member: ${error.message}`);
  }
  return data.length === 1 ? "ok" : "not_allowed";
}

export const setMemberRole = (ctx: OrgContext, membershipId: string, role: "admin" | "member") =>
  changeMember(ctx, membershipId, { role });

export const removeMember = (ctx: OrgContext, membershipId: string) =>
  changeMember(ctx, membershipId, { status: "removed" });

export async function getSubscription(ctx: OrgContext) {
  const { data, error } = await ctx.supabase
    .from("subscriptions")
    .select("plan, status, current_period_end, cancel_at_period_end, provider_customer_id, provider_subscription_id")
    .eq("organization_id", ctx.organization.id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load subscription: ${error.message}`);
  return data;
}
