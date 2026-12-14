import { describe, expect, it } from "vitest";
import { toQuoteDocument } from "@/lib/domain/quote-document";
import { quotePdfFilename, renderQuotePdf } from "@/lib/pdf/quote-pdf";
import { writeFileSync } from "node:fs";

const address = { address_line1: "1 Main St", address_line2: "", city: "Austin", region: "TX", postal_code: "78701", country: "US" };
const doc = (overrides: { items?: number; status?: "sent" | "accepted" } = {}) =>
  toQuoteDocument({
    organization: { ...address, name: "Alpha Roofing", email: "office@alpha.test", phone: "555-0100" },
    customer: { ...address, name: "Casey Customer", company: "Casey LLC", email: "casey@example.com" },
    quotation: {
      number: "Q-0007", title: "Roof repair", status: overrides.status ?? "sent", issue_date: "2026-03-01", expiry_date: "2026-03-31",
      currency: "USD", notes: "Thanks for your business", terms: "50% deposit on acceptance.", discount_type: "percent", discount_value: "10",
      subtotal: "1000.00", discount_total: "100.00", tax_total: "74.25", total: "974.25",
      responded_at: overrides.status === "accepted" ? "2026-03-05T10:00:00Z" : null,
      response_name: overrides.status === "accepted" ? "Casey Customer" : null,
    },
    items: Array.from({ length: overrides.items ?? 2 }, (_, i) => ({
      position: i, description: `Line item ${i + 1}`, quantity: "2.000", unit: "hr", unit_price: "250.00",
      discount_percent: i === 0 ? "5.00" : "0.00", tax_rate: "8.250", line_total: "500.00",
    })),
  });

const pageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe("quote PDF", () => {
  it("renders a valid single-page PDF", async () => {
    const pdf = await renderQuotePdf(doc(), "https://app.example/q/token");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1").trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf.length).toBeGreaterThan(2000);
    expect(pageCount(pdf)).toBe(1);
    if (process.env.PDF_SAMPLE_OUT) writeFileSync(process.env.PDF_SAMPLE_OUT, pdf);
  });

  it("flows long quotes onto more pages instead of clipping", async () => {
    const pdf = await renderQuotePdf(doc({ items: 80 }));
    expect(pageCount(pdf)).toBeGreaterThan(1);
  });

  it("renders responded quotes", async () => {
    const pdf = await renderQuotePdf(doc({ status: "accepted" }));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("builds a safe download filename", () => {
    const d = doc();
    expect(quotePdfFilename(d)).toBe("Quote-Q-0007.pdf");
    d.quote.number = 'EST/2026 "x"\r\n';
    expect(quotePdfFilename(d)).toBe("Quote-EST-2026-x.pdf");
  });
});
