import { z } from "zod";
import { COUNTRY_CODES, CURRENCY_CODES } from "@/lib/domain/locale";

const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`);

/** A percentage 0-100 with up to 3 decimals, kept as a string (no floats). */
export const percentString = (max = 100, decimals = 3) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? "0" : v))
    .pipe(
      z
        .string()
        .regex(new RegExp(`^\\d{1,3}(\\.\\d{1,${decimals}})?$`), "Enter a valid percentage")
        .refine((v) => Number(v) >= 0 && Number(v) <= max, `Must be between 0 and ${max}`),
    );

export const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address");

export const organizationProfileSchema = z.object({
  name: text(120).min(1, "Enter your business name"),
  email: optionalEmail,
  phone: text(40),
  addressLine1: text(200),
  addressLine2: text(200),
  city: text(120),
  region: text(120),
  postalCode: text(20),
  country: z.enum(COUNTRY_CODES, "Choose a country"),
  currency: z.enum(CURRENCY_CODES, "Choose a currency"),
  defaultTaxRate: percentString(),
});
export type OrganizationProfileValues = z.input<typeof organizationProfileSchema>;

export const quoteSettingsSchema = z.object({
  quotePrefix: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9\-_/]{0,10}$/, "Up to 10 letters, numbers, - _ or /"),
  nextQuoteNumber: z.coerce
    .number<string | number>("Enter a number")
    .int("Enter a whole number")
    .min(1, "Must be at least 1")
    .max(99_999_999, "Too large"),
  defaultValidityDays: z.coerce
    .number<string | number>("Enter a number")
    .int("Enter a whole number")
    .min(1, "Must be at least 1 day")
    .max(365, "Must be at most 365 days"),
  defaultTerms: text(5000),
  remindersEnabled: z.boolean(),
  reminderDays: z
    .string()
    .trim()
    .transform((v) => v.split(/[\s,]+/).filter(Boolean))
    .pipe(
      z
        .array(z.string().regex(/^\d{1,2}$/, "Use whole numbers of days, e.g. 3, 7"))
        .max(5, "At most 5 reminders")
        .transform((days) => days.map(Number))
        .refine((days) => days.every((d) => d >= 1 && d <= 90), "Each reminder must be 1-90 days after sending")
        .refine((days) => new Set(days).size === days.length, "Remove the duplicate day")
        .transform((days) => [...days].sort((a, b) => a - b)),
    ),
});
export type QuoteSettingsValues = z.input<typeof quoteSettingsSchema>;

export const addMemberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
  role: z.enum(["admin", "member"]),
});
export type AddMemberValues = z.input<typeof addMemberSchema>;
