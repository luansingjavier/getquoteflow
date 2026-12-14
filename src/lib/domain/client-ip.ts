/**
 * Client IP for rate limiting, from proxy headers.
 *
 * A client can put anything in X-Forwarded-For; only the value appended by
 * our own proxy is trustworthy. So: prefer headers the platform sets itself
 * (Vercel overwrites both), then the LAST X-Forwarded-For hop. This assumes
 * exactly one trusted proxy in front of the app; see docs/deployment.md.
 */
export function pickClientIp(headers: Headers): string {
  const candidates = [
    headers.get("x-vercel-forwarded-for")?.split(",")[0],
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for")?.split(",").at(-1),
  ];
  const ip = candidates.map((v) => v?.trim()).find(Boolean);
  return (ip || "unknown").slice(0, 64);
}
