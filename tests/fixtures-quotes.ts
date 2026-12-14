import type { DiscountType, LineInput } from "@/lib/domain/money";

export type QuoteFixture = {
  name: string;
  lines: LineInput[];
  discount: { type: DiscountType; value: string };
  expected: { subtotal: string; discountTotal: string; taxTotal: string; total: string };
};

/** Shared by the unit tests (TypeScript) and the database tests (triggers). */
export const QUOTE_FIXTURES: QuoteFixture[] = [
  {
    name: "single line, no tax, no discount",
    lines: [{ quantity: "2", unitPrice: "150.00" }],
    discount: { type: "none", value: "0" },
    expected: { subtotal: "300.00", discountTotal: "0.00", taxTotal: "0.00", total: "300.00" },
  },
  {
    name: "classic float trap: 0.1 + 0.2",
    lines: [
      { quantity: "1", unitPrice: "0.10" },
      { quantity: "1", unitPrice: "0.20" },
    ],
    discount: { type: "none", value: "0" },
    expected: { subtotal: "0.30", discountTotal: "0.00", taxTotal: "0.00", total: "0.30" },
  },
  {
    name: "fractional quantity rounds half-up per line",
    // 1.005 * 100.00 = 100.50 exactly; 2.675 * 1.00 = 2.675 -> 2.68
    lines: [
      { quantity: "1.005", unitPrice: "100.00" },
      { quantity: "2.675", unitPrice: "1.00" },
    ],
    discount: { type: "none", value: "0" },
    expected: { subtotal: "103.18", discountTotal: "0.00", taxTotal: "0.00", total: "103.18" },
  },
  {
    name: "line discount and mixed tax rates",
    // A: 10 * 19.99 = 199.90, 10% off -> 19.99, net 179.91, tax 8.25% = 14.842575
    // B: 3 * 45.50 = 136.50, net 136.50, tax 0
    lines: [
      { quantity: "10", unitPrice: "19.99", discountPercent: "10", taxRate: "8.25" },
      { quantity: "3", unitPrice: "45.50", taxRate: "0" },
    ],
    discount: { type: "none", value: "0" },
    expected: { subtotal: "316.41", discountTotal: "0.00", taxTotal: "14.84", total: "331.25" },
  },
  {
    name: "percent quote discount reduces the taxable base proportionally",
    // net 1000.00, 15% off -> 150.00, tax raw 200.00 * 0.85 = 170.00
    lines: [{ quantity: "4", unitPrice: "250.00", taxRate: "20" }],
    discount: { type: "percent", value: "15" },
    expected: { subtotal: "1000.00", discountTotal: "150.00", taxTotal: "170.00", total: "1020.00" },
  },
  {
    name: "fixed quote discount with tax",
    // net 333.33, fixed 33.33 -> 300.00 taxable; tax raw 33.333 * 300/333.33 = 30.00
    lines: [{ quantity: "1", unitPrice: "333.33", taxRate: "10" }],
    discount: { type: "fixed", value: "33.33" },
    expected: { subtotal: "333.33", discountTotal: "33.33", taxTotal: "30.00", total: "330.00" },
  },
  {
    name: "fixed discount larger than the subtotal is capped (total never negative)",
    lines: [{ quantity: "1", unitPrice: "50.00", taxRate: "10" }],
    discount: { type: "fixed", value: "80.00" },
    expected: { subtotal: "50.00", discountTotal: "50.00", taxTotal: "0.00", total: "0.00" },
  },
  {
    name: "100% line discount",
    lines: [
      { quantity: "1", unitPrice: "99.99", discountPercent: "100", taxRate: "5" },
      { quantity: "1", unitPrice: "10.00", taxRate: "5" },
    ],
    discount: { type: "none", value: "0" },
    expected: { subtotal: "10.00", discountTotal: "0.00", taxTotal: "0.50", total: "10.50" },
  },
  {
    name: "three-decimal tax rate (e.g. 9.975%)",
    // 1234.56 * 9.975% = 123.14736 -> 123.15
    lines: [{ quantity: "1", unitPrice: "1234.56", taxRate: "9.975" }],
    discount: { type: "none", value: "0" },
    expected: { subtotal: "1234.56", discountTotal: "0.00", taxTotal: "123.15", total: "1357.71" },
  },
  {
    name: "no lines",
    lines: [],
    discount: { type: "percent", value: "10" },
    expected: { subtotal: "0.00", discountTotal: "0.00", taxTotal: "0.00", total: "0.00" },
  },
];
