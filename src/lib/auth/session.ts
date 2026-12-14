import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { Database } from "@/lib/database.types";
import { createClient, type ServerClient } from "@/lib/supabase/server";

/**
 * Data Access Layer for identity and tenancy.
 *
 * Every protected page, Server Action and Route Handler starts here. The
 * organization is ALWAYS resolved from the signed-in user's own active
 * membership; no caller can pass an organization id in.
 */

export type Organization = Database["public"]["Tables"]["organizations"]["Row"];
export type MembershipRole = Database["public"]["Enums"]["membership_role"];

export type SessionUser = { id: string; email: string };

export type OrgContext = {
  supabase: ServerClient;
  user: SessionUser;
  organization: Organization;
  role: MembershipRole;
};

/** The verified signed-in user, or null. Deduplicated per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  // getUser() validates the session with the Auth server (not just the cookie).
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? "" };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

/** The user's active membership and organization, or null before onboarding. */
export const getOrgContext = cache(async (): Promise<OrgContext | null> => {
  const user = await getSessionUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("role, organizations(*)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(`Failed to load workspace: ${error.message}`);
  if (!data || !data.organizations) return null;

  return {
    supabase,
    user,
    organization: data.organizations,
    role: data.role,
  };
});

/** For pages: redirects to sign-in or onboarding when there is no workspace. */
export async function requireOrg(): Promise<OrgContext> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const context = await getOrgContext();
  if (!context) redirect("/onboarding");
  return context;
}

export function isAdminRole(role: MembershipRole): boolean {
  return role === "owner" || role === "admin";
}

/**
 * For Server Actions: returns the context or null instead of redirecting, so
 * the action can answer with a normal error result.
 */
export async function getOrgContextForAction(): Promise<OrgContext | null> {
  return getOrgContext();
}
