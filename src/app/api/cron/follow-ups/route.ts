import { safeEqual } from "@/lib/domain/tokens";
import { cronSecret } from "@/lib/env";
import { processFollowUps } from "@/lib/services/follow-ups";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Scheduled job: expire overdue quotes and send due follow-up emails.
 *
 * Invoked by a scheduler (Vercel Cron or any external cron) with
 *   Authorization: Bearer <CRON_SECRET>
 * Safe to run at any frequency and to overlap with itself: claiming is
 * atomic, so an email is never sent twice.
 */
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = cronSecret();
  if (!secret) {
    return Response.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  const provided = request.headers.get("authorization") ?? "";
  if (!safeEqual(provided, `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const errors: string[] = [];

  const expired = await admin.rpc("expire_overdue_quotes");
  if (expired.error) errors.push(`expire: ${expired.error.message}`);

  let followUps: Awaited<ReturnType<typeof processFollowUps>> | null = null;
  try {
    followUps = await processFollowUps({ limit: 50, admin });
  } catch (e) {
    errors.push(`follow-ups: ${e instanceof Error ? e.message : String(e)}`);
  }

  const pruned = await admin.rpc("prune_rate_limits");
  if (pruned.error) errors.push(`prune: ${pruned.error.message}`);

  for (const message of errors) console.error(`[cron] ${message}`);

  return Response.json(
    { ok: errors.length === 0, expiredQuotes: expired.data ?? 0, followUps, errors },
    { status: errors.length === 0 ? 200 : 500, headers: { "Cache-Control": "no-store" } },
  );
}
