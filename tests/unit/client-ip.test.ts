import { describe, expect, it } from "vitest";
import { pickClientIp } from "@/lib/domain/client-ip";

const h = (o: Record<string, string>) => new Headers(o);

describe("pickClientIp", () => {
  it("prefers the platform-set header over anything the client can send", () => {
    expect(pickClientIp(h({ "x-vercel-forwarded-for": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }))).toBe("203.0.113.7");
    expect(pickClientIp(h({ "x-real-ip": "203.0.113.8", "x-forwarded-for": "1.1.1.1, 203.0.113.8" }))).toBe("203.0.113.8");
  });
  it("uses the last X-Forwarded-For hop (added by our proxy), not the spoofable first", () => {
    expect(pickClientIp(h({ "x-forwarded-for": "6.6.6.6, 7.7.7.7, 203.0.113.9" }))).toBe("203.0.113.9");
  });
  it("rotating a forged first hop does not change the key", () => {
    const keys = new Set([1, 2, 3].map((i) => pickClientIp(h({ "x-forwarded-for": `10.0.0.${i}, 203.0.113.9` }))));
    expect(keys.size).toBe(1);
  });
  it("falls back to 'unknown' and bounds the length", () => {
    expect(pickClientIp(h({}))).toBe("unknown");
    expect(pickClientIp(h({ "x-real-ip": "a".repeat(500) })).length).toBeLessThanOrEqual(64);
  });
});
