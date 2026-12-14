import { describe, expect, it } from "vitest";
import { calculateQuote, formatMoney, percentOf, sumMoney } from "@/lib/domain/money";
import { QUOTE_FIXTURES } from "../fixtures-quotes";

describe("calculateQuote", () => {
  for (const fixture of QUOTE_FIXTURES) {
    it(fixture.name, () => {
      const result = calculateQuote(fixture.lines, fixture.discount);
      expect({
        subtotal: result.subtotal,
        discountTotal: result.discountTotal,
        taxTotal: result.taxTotal,
        total: result.total,
      }).toEqual(fixture.expected);
    });
  }

  it("reports per-line amounts", () => {
    const result = calculateQuote([
      { quantity: "10", unitPrice: "19.99", discountPercent: "10" },
    ]);
    expect(result.lines).toEqual([
      { subtotal: "199.90", discount: "19.99", total: "179.91" },
    ]);
  });

  it("treats blank or malformed input as zero instead of producing NaN", () => {
    const result = calculateQuote([
      { quantity: "", unitPrice: "abc" },
      { quantity: "2", unitPrice: "5" },
    ]);
    expect(result.total).toBe("10.00");
  });
});

describe("helpers", () => {
  it("sums without float error", () => {
    expect(sumMoney(["0.10", "0.20", "0.70"])).toBe("1.00");
  });
  it("computes a percentage and handles a zero denominator", () => {
    expect(percentOf("1", "3")).toBe("33.3");
    expect(percentOf("5", "0")).toBe("0.0");
  });
  it("formats currency", () => {
    expect(formatMoney("1234.5", "USD")).toBe("$1,234.50");
    expect(formatMoney("1234.5", "GBP", "en-GB")).toBe("£1,234.50");
  });
});
