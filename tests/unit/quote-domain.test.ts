import { beforeAll, describe, expect, it } from "vitest";
import { toQuoteDocument, trimDecimal, type QuoteDocumentSource } from "@/lib/domain/quote-document";
import { quoteSchema } from "@/lib/validation/quote";
import { safeNextPath } from "@/lib/validation/auth";
import { sanitizeSearch } from "@/lib/services/customers";

beforeAll(() => {
  process.env.QUOTE_TOKEN_SECRET = "unit-test-secret-0123456789abcdef-0123456789";
});

describe("public quote tokens", () => {
  it("are deterministic per quote, 256-bit, URL-safe and unique per quote", async () => {
    const { deriveQuoteToken, hashQuoteToken, isWellFormedToken } = await import("@/lib/domain/tokens");
    const a = deriveQuoteToken("11111111-1111-4111-8111-111111111111");
    const b = deriveQuoteToken("22222222-2222-4222-8222-222222222222");
    expect(a).toBe(deriveQuoteToken("11111111-1111-4111-8111-111111111111"));
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isWellFormedToken(a)).toBe(true);
    expect(isWellFormedToken("short")).toBe(false);
    expect(isWellFormedToken(`${a}/../x`)).toBe(false);
    expect(hashQuoteToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashQuoteToken(a)).not.toContain(a);
  });

  it("change completely when the secret changes", async () => {
    const { deriveQuoteToken } = await import("@/lib/domain/tokens");
    const id = "11111111-1111-4111-8111-111111111111";
    const before = deriveQuoteToken(id);
    process.env.QUOTE_TOKEN_SECRET = "a-different-secret-0123456789abcdef-0123456789";
    expect(deriveQuoteToken(id)).not.toBe(before);
    process.env.QUOTE_TOKEN_SECRET = "unit-test-secret-0123456789abcdef-0123456789";
  });

  it("refuse to work with a missing or short secret", async () => {
    const { deriveQuoteToken } = await import("@/lib/domain/tokens");
    process.env.QUOTE_TOKEN_SECRET = "too-short";
    expect(() => deriveQuoteToken("x")).toThrow(/at least 32/);
    delete process.env.QUOTE_TOKEN_SECRET;
    expect(() => deriveQuoteToken("x")).toThrow(/QUOTE_TOKEN_SECRET/);
    process.env.QUOTE_TOKEN_SECRET = "unit-test-secret-0123456789abcdef-0123456789";
  });
});

const SECRET_QUOTE_NOTE = "INTERNAL-QUOTE-NOTE margin is 40%";
const SECRET_CUSTOMER_NOTE = "INTERNAL-CUSTOMER-NOTE slow payer";

function source(): QuoteDocumentSource {
  const address = { address_line1: "1 Main St", address_line2: "", city: "Austin", region: "TX", postal_code: "78701", country: "US" };
  return {
    organization: { ...address, name: "Alpha Roofing", email: "office@alpha.test", phone: "555-0100", logo_path: null,
      // extra internal columns that must not leak
      ...({ next_quote_number: 42, created_by: "user-id" } as object) },
    customer: { ...address, name: "Casey Customer", company: "Casey LLC", email: "casey@example.com",
      ...({ notes: SECRET_CUSTOMER_NOTE, phone: "555-0199" } as object) },
    quotation: {
      number: "Q-0007", title: "Roof repair", status: "sent", issue_date: "2026-03-01", expiry_date: "2026-03-31",
      currency: "USD", notes: "Thanks for your business", terms: "50% deposit", discount_type: "percent", discount_value: "10.00",
      subtotal: "1000", discount_total: "100.00", tax_total: "74.25", total: "974.25", responded_at: null, response_name: null,
      ...({ internal_notes: SECRET_QUOTE_NOTE, public_token_hash: "abc123hash", organization_id: "org-id" } as object),
    },
    items: [
      { position: 1, description: "Second", quantity: "1.500", unit: "hr", unit_price: "80", discount_percent: "0.00", tax_rate: "8.250", line_total: "120.00" },
      { position: 0, description: "First", quantity: "2.000", unit: "", unit_price: "440.00", discount_percent: "0.00", tax_rate: "8.250", line_total: "880.00" },
    ],
  };
}

describe("toQuoteDocument", () => {
  it("never exposes internal notes, token hashes or other internal columns", () => {
    const json = JSON.stringify(toQuoteDocument(source()));
    expect(json).not.toContain("INTERNAL-QUOTE-NOTE");
    expect(json).not.toContain("INTERNAL-CUSTOMER-NOTE");
    expect(json).not.toContain("abc123hash");
    expect(json).not.toContain("org-id");
    expect(json).not.toContain("user-id");
    expect(json).not.toContain("555-0199"); // customer phone is not part of the document
  });

  it("orders items, formats amounts and labels the discount", () => {
    const doc = toQuoteDocument(source());
    expect(doc.items.map((i) => i.description)).toEqual(["First", "Second"]);
    expect(doc.items[0]).toMatchObject({ quantity: "2", unitPrice: "440.00", taxRate: "8.25", lineTotal: "880.00" });
    expect(doc.items[1]).toMatchObject({ quantity: "1.5", unitPrice: "80.00" });
    expect(doc.quote.subtotal).toBe("1000.00");
    expect(doc.quote.discountLabel).toBe("Discount (10%)");
    expect(doc.organization.addressLines).toEqual(["1 Main St", "Austin, TX, 78701", "United States"]);
  });

  it("omits the discount label when there is no discount", () => {
    const s = source();
    s.quotation.discount_type = "none";
    expect(toQuoteDocument(s).quote.discountLabel).toBeNull();
  });

  it("trims trailing zeros", () => {
    expect([trimDecimal("2.000"), trimDecimal("1.500"), trimDecimal("10"), trimDecimal("0.000")]).toEqual(["2", "1.5", "10", "0"]);
  });
});

describe("quote validation", () => {
  const valid = {
    customerId: "11111111-1111-4111-8111-111111111111", title: "Job", issueDate: "2026-03-01", expiryDate: "2026-03-31",
    notes: "", terms: "", internalNotes: "", discountType: "none", discountValue: "",
    items: [{ description: "Labour", quantity: "2", unit: "hr", unitPrice: "50.00", discountPercent: "", taxRate: "" }],
  };
  const issues = (input: unknown) => {
    const r = quoteSchema.safeParse(input);
    return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
  };

  it("accepts a valid quote and normalises blanks to 0", () => {
    const r = quoteSchema.parse(valid);
    expect(r.items[0].taxRate).toBe("0");
    expect(r.discountValue).toBe("0");
  });

  it.each([
    ["no items", { ...valid, items: [] }, "items"],
    ["zero quantity", { ...valid, items: [{ ...valid.items[0], quantity: "0" }] }, "items.0.quantity"],
    ["negative price", { ...valid, items: [{ ...valid.items[0], unitPrice: "-5" }] }, "items.0.unitPrice"],
    ["price with 3 decimals", { ...valid, items: [{ ...valid.items[0], unitPrice: "1.999" }] }, "items.0.unitPrice"],
    ["scientific notation", { ...valid, items: [{ ...valid.items[0], unitPrice: "1e9" }] }, "items.0.unitPrice"],
    ["tax over 100", { ...valid, items: [{ ...valid.items[0], taxRate: "101" }] }, "items.0.taxRate"],
    ["blank description", { ...valid, items: [{ ...valid.items[0], description: "  " }] }, "items.0.description"],
    ["expiry before issue", { ...valid, expiryDate: "2026-02-01" }, "expiryDate"],
    ["impossible date", { ...valid, issueDate: "2026-02-31" }, "issueDate"],
    ["percent discount over 100", { ...valid, discountType: "percent", discountValue: "150" }, "discountValue"],
    ["bad customer id", { ...valid, customerId: "1 or 1=1" }, "customerId"],
  ])("rejects %s", (_name, input, path) => {
    expect(issues(input)).toContain(path);
  });
});

describe("input hardening helpers", () => {
  it("safeNextPath only allows same-site relative paths", () => {
    expect(safeNextPath("/quotes/1")).toBe("/quotes/1");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null, undefined, "/x?u=http://a"]) {
      expect(safeNextPath(bad as string)).toBe("/dashboard");
    }
  });

  it("sanitizeSearch strips filter and wildcard syntax", () => {
    expect(sanitizeSearch("  o'brien, (roof)%_* ")).toBe("o'brien roof");
    expect(sanitizeSearch("name.ilike.*,id.neq.0")).toBe("name.ilike. id.neq.0");
    expect(sanitizeSearch("a".repeat(200))).toHaveLength(80);
  });
});
