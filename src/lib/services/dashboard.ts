import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { summarizeDashboard, type DashboardSummary, type RawDashboardMetrics } from "@/lib/domain/dashboard";

/** `days` limits the figures to quotes created in the last N days; null = all time. */
export async function getDashboardSummary(ctx: OrgContext, days: number | null): Promise<DashboardSummary> {
  const since = days === null ? null : new Date(Date.now() - days * 86_400_000);
  const { data, error } = await ctx.supabase.rpc("dashboard_metrics", {
    p_organization_id: ctx.organization.id,
    p_since: (since ? since.toISOString() : null) as string,
  });
  if (error) throw new Error(`Failed to load dashboard: ${error.message}`);
  return summarizeDashboard(data as unknown as RawDashboardMetrics);
}

export async function listRecentQuotes(ctx: OrgContext, limit = 6) {
  const { data, error } = await ctx.supabase
    .from("quotations")
    .select("id, number, title, status, total, currency, created_at, customers!inner(name)")
    .eq("organization_id", ctx.organization.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Failed to load recent quotes: ${error.message}`);
  return data;
}

export async function listRecentActivity(ctx: OrgContext, limit = 10) {
  const { data, error } = await ctx.supabase
    .from("activities")
    .select("id, type, actor, entity_type, entity_id, summary, created_at")
    .eq("organization_id", ctx.organization.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Failed to load activity: ${error.message}`);
  return data;
}
