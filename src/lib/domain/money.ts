/**
 * Decimal-safe quotation arithmetic.
 *
 * The DATABASE is the authority for stored totals (see the triggers in
 * supabase/migrations/*_customers_quotes.sql). This module mirrors exactly the
 * same rules so the quote builder can show a live preview, and the database
 * tests assert that both implementations agree.
 *
 * Rules (all amounts rounded half-up to 2 decimals at the marked steps):
 *   line_subtotal  = round(quantity * unit_price)
 *   line_discount  = round(line_subtotal * discount_percent / 100)
 *   line_total     = line_subtotal - line_discount
 *   subtotal       = sum(line_total)
 *   discount_total = percent: round(subtotal * value / 100)
 *                    fixed:   min(value, subtotal)
 *   tax_total      = round(sum(line_total * tax_rate / 100) * (subtotal - discount_total) / subtotal)
 *   total          = subtotal - discount_total + tax_total
 *
 * Pure module: safe to import from client and server code. Never uses floats.
 */
import Decimal from "decimal.js";

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type DiscountType = "none" | "percent" | "fixed";

export type LineInput = {
  quantity: string | number;
  unitPrice: string | number;
  discountPercent?: string | number;
  taxRate?: string | number;
};

export type LineTotals = {
  subtotal: string;
  discount: string;
  total: string;
};

export type QuoteTotals = {
  lines: LineTotals[];
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  total: string;
};

function dec(value: string | number | undefined): Decimal {
  if (value === undefined || value === "") return new D(0);
  try {
    const d = new D(value);
    return d.isFinite() ? d : new D(0);
  } catch {
    return new D(0);
  }
}

function round2(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function calculateQuote(
  lines: readonly LineInput[],
  discount: { type: DiscountType; value: string | number } = {
    type: "none",
    value: 0,
  },
): QuoteTotals {
  let subtotal = new D(0);
  let taxRaw = new D(0);

  const lineTotals = lines.map((line) => {
    const lineSubtotal = round2(dec(line.quantity).times(dec(line.unitPrice)));
    const lineDiscount = round2(
      lineSubtotal.times(dec(line.discountPercent)).div(100),
    );
    const lineTotal = lineSubtotal.minus(lineDiscount);
    subtotal = subtotal.plus(lineTotal);
    taxRaw = taxRaw.plus(lineTotal.times(dec(line.taxRate)).div(100));
    return {
      subtotal: lineSubtotal.toFixed(2),
      discount: lineDiscount.toFixed(2),
      total: lineTotal.toFixed(2),
    };
  });

  let discountTotal = new D(0);
  if (discount.type === "percent") {
    discountTotal = round2(subtotal.times(dec(discount.value)).div(100));
  } else if (discount.type === "fixed") {
    discountTotal = Decimal.min(dec(discount.value), subtotal);
  }

  const taxTotal = subtotal.gt(0)
    ? round2(taxRaw.times(subtotal.minus(discountTotal)).div(subtotal))
    : new D(0);

  return {
    lines: lineTotals,
    subtotal: subtotal.toFixed(2),
    discountTotal: discountTotal.toFixed(2),
    taxTotal: taxTotal.toFixed(2),
    total: subtotal.minus(discountTotal).plus(taxTotal).toFixed(2),
  };
}

/** Sums decimal strings without floating point. */
export function sumMoney(values: readonly (string | number)[]): string {
  return values.reduce<Decimal>((acc, v) => acc.plus(dec(v)), new D(0)).toFixed(2);
}

/** Percentage (0-100, one decimal) of part/whole; "0.0" when whole is 0. */
export function percentOf(part: string | number, whole: string | number): string {
  const w = dec(whole);
  if (w.isZero()) return "0.0";
  return dec(part).times(100).div(w).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1);
}

export function formatMoney(
  amount: string | number,
  currency: string,
  locale = "en-US",
): string {
  // Intl needs a number; amounts are bounded to numeric(14,2), well inside the
  // range where a double represents 2-decimal values exactly enough to format.
  const value = Number(dec(amount).toFixed(2));
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
    }).format(value);
  } catch {
    return `${currency} ${dec(amount).toFixed(2)}`;
  }
}
