import { describe, expect, it } from "vitest";
import {
  QUOTE_STATUSES,
  canTransition,
  isEditable,
  isOpenForResponse,
  isPastExpiry,
  isTerminal,
} from "@/lib/domain/quote-status";

describe("quote status transitions", () => {
  it("allows the documented forward transitions", () => {
    expect(canTransition("draft", "sent")).toBe(true);
    expect(canTransition("sent", "viewed")).toBe(true);
    expect(canTransition("sent", "accepted")).toBe(true);
    expect(canTransition("viewed", "accepted")).toBe(true);
    expect(canTransition("viewed", "rejected")).toBe(true);
    expect(canTransition("sent", "expired")).toBe(true);
  });

  it("never allows a draft to be accepted, rejected, viewed or expired", () => {
    for (const to of ["viewed", "accepted", "rejected", "expired"] as const) {
      expect(canTransition("draft", to)).toBe(false);
    }
  });

  it("allows no transition out of a terminal status (replay protection)", () => {
    for (const from of ["accepted", "rejected", "expired"] as const) {
      expect(isTerminal(from)).toBe(true);
      for (const to of QUOTE_STATUSES) {
        expect(canTransition(from, to)).toBe(false);
      }
    }
  });

  it("never allows moving backwards", () => {
    expect(canTransition("viewed", "sent")).toBe(false);
    expect(canTransition("sent", "draft")).toBe(false);
  });

  it("only sent and viewed quotes are open for a customer response", () => {
    expect(QUOTE_STATUSES.filter(isOpenForResponse)).toEqual(["sent", "viewed"]);
  });

  it("only drafts are editable", () => {
    expect(QUOTE_STATUSES.filter(isEditable)).toEqual(["draft"]);
  });
});

describe("isPastExpiry", () => {
  it("is valid through the whole expiry date and expired the day after", () => {
    expect(isPastExpiry("2026-03-10", "2026-03-09")).toBe(false);
    expect(isPastExpiry("2026-03-10", "2026-03-10")).toBe(false);
    expect(isPastExpiry("2026-03-10", "2026-03-11")).toBe(true);
  });
  it("never expires without an expiry date", () => {
    expect(isPastExpiry(null, "2099-01-01")).toBe(false);
  });
});
