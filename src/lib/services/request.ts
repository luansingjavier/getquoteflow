import "server-only";
import { headers } from "next/headers";
import { pickClientIp } from "@/lib/domain/client-ip";

/** Best-effort client IP for rate limiting. */
export async function clientIp(): Promise<string> {
  return pickClientIp(await headers());
}
