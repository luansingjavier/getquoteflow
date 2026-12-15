"use server";

import { revalidatePath } from "next/cache";
import { createCheckoutSessionUrl, createPortalSessionUrl, ENTITLED_STATUSES } from "@/lib/billing/stripe";
import { fail, ok, validationFailure, type ActionResult } from "@/lib/action-result";
import { getOrgContextForAction, isAdminRole } from "@/lib/auth/session";
import { MAX_LOGO_BYTES } from "@/lib/domain/image";
import { isPlanId } from "@/lib/domain/plans";
import { appUrl, stripeConfig } from "@/lib/env";
import {
  addMember, getSubscription, removeLogo, removeMember, setMemberRole, updateOrganizationProfile,
  updateQuoteSettings, uploadLogo,
} from "@/lib/services/settings";
import { uuidSchema } from "@/lib/validation/customer";
import { addMemberSchema, organizationProfileSchema, quoteSettingsSchema } from "@/lib/validation/organization";

const SESSION_EXPIRED = "Your session has expired. Please sign in again.";
const ADMIN_ONLY = "Only an owner or admin can change these settings.";
const OWNER_ONLY = "Only an owner can manage the team.";

// The role checks below give a clear message; the database enforces the same rule.

export async function updateProfileAction(input: unknown): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (!isAdminRole(ctx.role)) return fail(ADMIN_ONLY);
  const parsed = organizationProfileSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  if (!(await updateOrganizationProfile(ctx, parsed.data))) return fail(ADMIN_ONLY);
  revalidatePath("/", "layout");
  return ok(undefined, "Business profile saved.");
}

export async function updateQuoteSettingsAction(input: unknown): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (!isAdminRole(ctx.role)) return fail(ADMIN_ONLY);
  const parsed = quoteSettingsSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  if (!(await updateQuoteSettings(ctx, parsed.data))) return fail(ADMIN_ONLY);
  return ok(undefined, "Quote settings saved.");
}

export async function uploadLogoAction(formData: FormData): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (!isAdminRole(ctx.role)) return fail(ADMIN_ONLY);

  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return fail("Choose an image to upload.");
  if (file.size > MAX_LOGO_BYTES) return fail("The logo must be 512 KB or smaller.");

  const result = await uploadLogo(ctx, new Uint8Array(await file.arrayBuffer()));
  if (result === "too_large") return fail("The logo must be 512 KB or smaller.");
  if (result === "unsupported_type") return fail("Upload a PNG, JPEG or WebP image.");
  if (result === "forbidden") return fail(ADMIN_ONLY);
  return ok(undefined, "Logo updated.");
}

export async function removeLogoAction(): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (!isAdminRole(ctx.role)) return fail(ADMIN_ONLY);
  if (!(await removeLogo(ctx))) return fail(ADMIN_ONLY);
  return ok(undefined, "Logo removed.");
}

export async function addMemberAction(input: unknown): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (ctx.role !== "owner") return fail(OWNER_ONLY);
  const parsed = addMemberSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const result = await addMember(ctx, parsed.data.email, parsed.data.role);
  switch (result) {
    case "added":
      return ok(undefined, "Team member added.");
    case "user_not_found":
      return fail("No account uses that email yet. Ask them to sign up first, then add them here.", { email: "No account with this email" });
    case "already_member":
      return fail("That person already belongs to a workspace.", { email: "Already in a workspace" });
    case "seat_limit_reached":
      return fail("You have reached the user limit for your plan.");
    default:
      return fail(OWNER_ONLY);
  }
}

export async function setMemberRoleAction(membershipId: unknown, role: unknown): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (ctx.role !== "owner") return fail(OWNER_ONLY);
  const id = uuidSchema.safeParse(membershipId);
  if (!id.success || (role !== "admin" && role !== "member")) return fail("That team member no longer exists.");

  const result = await setMemberRole(ctx, id.data, role);
  if (result === "last_owner") return fail("A workspace must keep at least one owner.");
  if (result !== "ok") return fail("That team member no longer exists.");
  return ok(undefined, "Role updated.");
}

export async function removeMemberAction(membershipId: unknown): Promise<ActionResult> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (ctx.role !== "owner") return fail(OWNER_ONLY);
  const id = uuidSchema.safeParse(membershipId);
  if (!id.success) return fail("That team member no longer exists.");

  const result = await removeMember(ctx, id.data);
  if (result === "last_owner") return fail("A workspace must keep at least one owner.");
  if (result !== "ok") return fail("That team member no longer exists.");
  return ok(undefined, "Team member removed.");
}

const BILLING_OFF = "Billing is not enabled.";

/**
 * Starts a Stripe Checkout for the chosen plan and returns its URL. Paying
 * does not change the plan here: only Stripe's signed webhook does.
 */
export async function startCheckoutAction(plan: unknown): Promise<ActionResult<{ url: string }>> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (ctx.role !== "owner") return fail("Only an owner can manage billing.");
  const config = stripeConfig();
  if (!config) return fail(BILLING_OFF);
  if (!isPlanId(plan)) return fail("Choose one of the listed plans.");

  const subscription = await getSubscription(ctx);
  if (subscription && ENTITLED_STATUSES.includes(subscription.status)) {
    return fail("This workspace already has a subscription. Use Manage billing to change it.");
  }
  try {
    const url = await createCheckoutSessionUrl(config, {
      priceId: config.prices[plan],
      organizationId: ctx.organization.id,
      customerId: subscription?.provider_customer_id ?? null,
      email: ctx.user.email ?? "",
      successUrl: `${appUrl()}/settings?billing=success#billing`,
      cancelUrl: `${appUrl()}/settings?billing=cancelled#billing`,
    });
    return ok({ url });
  } catch (e) {
    console.error("[billing] checkout session failed:", e instanceof Error ? e.message : e);
    return fail("Checkout is unavailable right now. Please try again shortly.");
  }
}

/** Returns a Stripe customer-portal URL for the workspace's own subscription. */
export async function billingPortalAction(): Promise<ActionResult<{ url: string }>> {
  const ctx = await getOrgContextForAction();
  if (!ctx) return fail(SESSION_EXPIRED);
  if (ctx.role !== "owner") return fail("Only an owner can manage billing.");
  const config = stripeConfig();
  if (!config) return fail(BILLING_OFF);

  const subscription = await getSubscription(ctx);
  if (!subscription?.provider_customer_id) return fail("This workspace has no subscription to manage.");
  try {
    const url = await createPortalSessionUrl(config, subscription.provider_customer_id, `${appUrl()}/settings#billing`);
    return ok({ url });
  } catch (e) {
    console.error("[billing] portal session failed:", e instanceof Error ? e.message : e);
    return fail("The billing portal is unavailable right now. Please try again shortly.");
  }
}
