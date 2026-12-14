import { z } from "zod";
import { COUNTRY_CODES } from "@/lib/domain/locale";
import { optionalEmail } from "./organization";

const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`);

export const customerSchema = z.object({
  name: text(160).min(1, "Enter the customer's name"),
  company: text(160),
  email: optionalEmail,
  phone: text(40),
  addressLine1: text(200),
  addressLine2: text(200),
  city: text(120),
  region: text(120),
  postalCode: text(20),
  country: z.union([z.literal(""), z.enum(COUNTRY_CODES)]),
  notes: text(5000),
});
export type CustomerValues = z.input<typeof customerSchema>;

export const uuidSchema = z.uuid();
