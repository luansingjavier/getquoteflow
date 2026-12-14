import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { quoteTokenSecret } from "@/lib/env";

/**
 * Public quote link tokens.
 *
 * token = base64url(HMAC-SHA256(QUOTE_TOKEN_SECRET, "quote-link:v1:" + quotationId))
 *   - 256 bits, unguessable without the secret
 *   - derived, so the server can show "copy link" again without storing it
 *
 * The database stores only SHA-256(token). A database leak therefore does
 * not reveal any working quote link.
 */

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function deriveQuoteToken(quotationId: string): string {
  return createHmac("sha256", quoteTokenSecret())
    .update(`quote-link:v1:${quotationId}`)
    .digest("base64url");
}

export function hashQuoteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isWellFormedToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

/** Constant-time string comparison for secrets of equal expected length. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
