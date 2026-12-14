import "server-only";
import { headers } from "next/headers";

/**
 * Best-effort client IP for rate limiting. On Vercel (and most proxies) the
 * platform sets x-forwarded-for; the left-most entry is the client.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (forwarded || h.get("x-real-ip") || "unknown").slice(0, 64);
}
