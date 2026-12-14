import { z } from "zod";

const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`);

/** Non-negative decimal kept as a string, with a bounded number of decimals. */
function decimalString(opts: { decimals: number; max: number; min?: number; positive?: boolean; label: string }) {
  const pattern = new RegExp(`^\\d{1,12}(\\.\\d{1,${opts.decimals}})?$`);
  return z
    .string()
    .trim()
    .min(1, `Enter ${opts.label}`)
    .regex(pattern, `Enter a valid number (up to ${opts.decimals} decimals)`)
    .refine((v) => Number(v) <= opts.max, `Must be at most ${opts.max}`)
    .refine((v) => (opts.positive ? Number(v) > 0 : Number(v) >= (opts.min ?? 0)), opts.positive ? "Must be greater than 0" : "Must not be negative");
}

const optionalDecimal = (schema: z.ZodType<string, string>) =>
  z.string().trim().transform((v) => (v === "" ? "0" : v)).pipe(schema);

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, "Choose a valid date");

export const quoteItemSchema = z.object({
  description: text(1000).min(1, "Describe the item"),
  quantity: decimalString({ decimals: 3, max: 1_000_000, positive: true, label: "a quantity" }),
  unit: text(20),
  unitPrice: decimalString({ decimals: 2, max: 100_000_000, label: "a price" }),
  discountPercent: optionalDecimal(decimalString({ decimals: 2, max: 100, label: "a discount" })),
  taxRate: optionalDecimal(decimalString({ decimals: 3, max: 100, label: "a tax rate" })),
});

export const quoteSchema = z
  .object({
    customerId: z.uuid("Choose a customer"),
    title: text(200),
    issueDate: isoDate,
    expiryDate: z.union([z.literal(""), isoDate]),
    notes: text(5000),
    terms: text(5000),
    internalNotes: text(5000),
    discountType: z.enum(["none", "percent", "fixed"]),
    discountValue: optionalDecimal(decimalString({ decimals: 2, max: 100_000_000, label: "a discount" })),
    items: z.array(quoteItemSchema).min(1, "Add at least one line item").max(100, "At most 100 line items"),
  })
  .superRefine((v, ctx) => {
    if (v.expiryDate && v.expiryDate < v.issueDate) {
      ctx.addIssue({ code: "custom", path: ["expiryDate"], message: "Must be on or after the issue date" });
    }
    if (v.discountType === "percent" && Number(v.discountValue) > 100) {
      ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Must be at most 100%" });
    }
  });

export type QuoteValues = z.input<typeof quoteSchema>;
export type QuoteInput = z.output<typeof quoteSchema>;
export type QuoteItemValues = z.input<typeof quoteItemSchema>;

export const manualResponseSchema = z.object({
  status: z.enum(["accepted", "rejected"]),
  note: text(120),
});

export const publicResponseSchema = z.object({
  action: z.enum(["accepted", "rejected"]),
  name: z.string().trim().min(1, "Enter your name").max(120, "Use at most 120 characters"),
  note: text(2000),
});
export type PublicResponseValues = z.input<typeof publicResponseSchema>;
