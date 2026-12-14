import { countryName } from "@/lib/domain/locale";
import type { QuoteStatus } from "@/lib/domain/quote-status";

/**
 * The customer-facing representation of a quotation, shared by the PDF, the
 * public quote page and emails.
 *
 * `toQuoteDocument` is the single place that decides what a customer may see.
 * It copies an explicit allow-list of fields; internal notes (on the quote
 * and on the customer) and every other internal column are never included.
 */

export type QuoteDocument = {
  organization: {
    name: string;
    email: string;
    phone: string;
    addressLines: string[];
    logoUrl: string | null;
    country: string;
  };
  customer: {
    name: string;
    company: string;
    email: string;
    addressLines: string[];
  };
  quote: {
    number: string;
    title: string;
    status: QuoteStatus;
    issueDate: string;
    expiryDate: string | null;
    currency: string;
    notes: string;
    terms: string;
    discountLabel: string | null;
    subtotal: string;
    discountTotal: string;
    taxTotal: string;
    total: string;
    respondedAt: string | null;
    responseName: string | null;
  };
  items: {
    description: string;
    quantity: string;
    unit: string;
    unitPrice: string;
    discountPercent: string;
    taxRate: string;
    lineTotal: string;
  }[];
};

type AddressSource = {
  address_line1: string;
  address_line2: string;
  city: string;
  region: string;
  postal_code: string;
  country: string;
};

export type QuoteDocumentSource = {
  organization: AddressSource & { name: string; email: string; phone: string; logo_path?: string | null };
  customer: AddressSource & { name: string; company: string; email: string };
  quotation: {
    number: string;
    title: string;
    status: QuoteStatus;
    issue_date: string;
    expiry_date: string | null;
    currency: string;
    notes: string;
    terms: string;
    discount_type: "none" | "percent" | "fixed";
    discount_value: string | number;
    subtotal: string | number;
    discount_total: string | number;
    tax_total: string | number;
    total: string | number;
    responded_at: string | null;
    response_name: string | null;
  };
  items: {
    position: number;
    description: string;
    quantity: string | number;
    unit: string;
    unit_price: string | number;
    discount_percent: string | number;
    tax_rate: string | number;
    line_total: string | number;
  }[];
  logoUrl?: string | null;
};

export function addressLines(a: AddressSource): string[] {
  return [
    a.address_line1,
    a.address_line2,
    [a.city, a.region, a.postal_code].filter(Boolean).join(", "),
    countryName(a.country),
  ].filter((line): line is string => Boolean(line && line.trim()));
}

/** "2.000" -> "2", "1.500" -> "1.5", "10" -> "10" */
export function trimDecimal(value: string | number): string {
  const s = String(value);
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

const money = (v: string | number) => {
  const s = String(v);
  if (!s.includes(".")) return `${s}.00`;
  const [int, frac] = s.split(".");
  return `${int}.${(frac + "00").slice(0, 2)}`;
};

export function toQuoteDocument(src: QuoteDocumentSource): QuoteDocument {
  const q = src.quotation;
  return {
    organization: {
      name: src.organization.name,
      email: src.organization.email,
      phone: src.organization.phone,
      addressLines: addressLines(src.organization),
      logoUrl: src.logoUrl ?? null,
      country: src.organization.country,
    },
    customer: {
      name: src.customer.name,
      company: src.customer.company,
      email: src.customer.email,
      addressLines: addressLines(src.customer),
    },
    quote: {
      number: q.number,
      title: q.title,
      status: q.status,
      issueDate: q.issue_date,
      expiryDate: q.expiry_date,
      currency: q.currency,
      notes: q.notes,
      terms: q.terms,
      discountLabel:
        q.discount_type === "percent"
          ? `Discount (${trimDecimal(q.discount_value)}%)`
          : q.discount_type === "fixed"
            ? "Discount"
            : null,
      subtotal: money(q.subtotal),
      discountTotal: money(q.discount_total),
      taxTotal: money(q.tax_total),
      total: money(q.total),
      respondedAt: q.responded_at,
      responseName: q.response_name,
    },
    items: [...src.items]
      .sort((a, b) => a.position - b.position)
      .map((i) => ({
        description: i.description,
        quantity: trimDecimal(i.quantity),
        unit: i.unit,
        unitPrice: money(i.unit_price),
        discountPercent: trimDecimal(i.discount_percent),
        taxRate: trimDecimal(i.tax_rate),
        lineTotal: money(i.line_total),
      })),
  };
}
