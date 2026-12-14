import { describe, expect, it } from "vitest";
import { toQuoteDocument } from "@/lib/domain/quote-document";
import { deliveryEmail, escapeHtml, reminderEmail } from "@/lib/email/templates";

const address = { address_line1: "", address_line2: "", city: "", region: "", postal_code: "", country: "US" };
const XSS = `<script>alert("x")</script>`;
const doc = (name = "Alpha Roofing", customer = "Casey Customer", title = "Roof repair") =>
  toQuoteDocument({
    organization: { ...address, name, email: "office@alpha.test", phone: "" },
    customer: { ...address, name: customer, company: "", email: "casey@example.com" },
    quotation: {
      number: "Q-0007", title, status: "sent", issue_date: "2026-03-01", expiry_date: "2026-03-31", currency: "USD",
      notes: "", terms: "", discount_type: "none", discount_value: "0", subtotal: "1000.00", discount_total: "0.00",
      tax_total: "82.50", total: "1082.50", responded_at: null, response_name: null,
    },
    items: [{ position: 0, description: "Work", quantity: "1", unit: "", unit_price: "1000.00", discount_percent: "0", tax_rate: "8.25", line_total: "1000.00" }],
  });
const URL = "https://app.example/q/abcDEF123_-abcDEF123_-abcDEF123_-abcDEF1234";

describe("escapeHtml", () => {
  it("escapes every HTML-significant character", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  });
});

describe.each([["delivery", deliveryEmail], ["reminder", reminderEmail]] as const)("%s email", (_name, build) => {
  it("includes the quote number, total, business name and link in HTML and text", () => {
    const email = build(doc(), URL);
    for (const body of [email.html, email.text]) {
      expect(body).toContain("Q-0007");
      expect(body).toContain("$1,082.50");
      expect(body).toContain("Alpha Roofing");
      expect(body).toContain(URL);
    }
    expect(email.subject).toContain("Q-0007");
    expect(email.subject).toContain("Alpha Roofing");
  });

  it("never emits user-supplied markup into the HTML body", () => {
    const email = build(doc(XSS, XSS, XSS), URL);
    expect(email.html).not.toContain("<script");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("keeps the subject on one line (no header injection)", () => {
    const email = build(doc("Alpha\r\nBcc: evil@example.com", "Casey", "Job\nX-Injected: 1"), URL);
    expect(email.subject).not.toMatch(/[\r\n]/);
  });
});
