import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { supabaseServiceRoleKey, supabaseUrl } from "@/lib/env";

/**
 * Service-role client. BYPASSES Row Level Security.
 *
 * Use only where there is no signed-in user to act as:
 *   - the public quote page (lookup by token hash)
 *   - the scheduled follow-up job
 *   - verified billing webhooks
 * Never use it to serve a dashboard request, and never pass it an
 * organization id that came from a client.
 */
export function createAdminClient() {
  return createSupabaseClient<Database>(supabaseUrl(), supabaseServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type AdminClient = ReturnType<typeof createAdminClient>;
