"use client";

import type { UseFormReturn } from "react-hook-form";
import { Field, fieldAria, NativeSelect } from "@/components/forms/field";
import { Input } from "@/components/ui/input";
import { COUNTRIES, CURRENCIES, defaultCurrencyFor } from "@/lib/domain/locale";
import type { OrganizationProfileValues } from "@/lib/validation/organization";

/** Business profile inputs shared by onboarding and settings. */
export function OrganizationFields({
  form,
  syncCurrencyWithCountry = false,
}: {
  form: UseFormReturn<OrganizationProfileValues>;
  syncCurrencyWithCountry?: boolean;
}) {
  const e = form.formState.errors;
  const country = form.register("country");

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="name" label="Business name" error={e.name?.message} className="sm:col-span-2">
        <Input autoComplete="organization" {...fieldAria("name", e.name?.message)} {...form.register("name")} />
      </Field>
      <Field id="email" label="Business email" optional error={e.email?.message} hint="Shown on your quotes.">
        <Input type="email" autoComplete="email" {...fieldAria("email", e.email?.message, "Shown on your quotes.")} {...form.register("email")} />
      </Field>
      <Field id="phone" label="Phone" optional error={e.phone?.message}>
        <Input type="tel" autoComplete="tel" {...fieldAria("phone", e.phone?.message)} {...form.register("phone")} />
      </Field>
      <Field id="addressLine1" label="Address" optional error={e.addressLine1?.message} className="sm:col-span-2">
        <Input autoComplete="address-line1" {...fieldAria("addressLine1", e.addressLine1?.message)} {...form.register("addressLine1")} />
      </Field>
      <Field id="addressLine2" label="Address line 2" optional error={e.addressLine2?.message} className="sm:col-span-2">
        <Input autoComplete="address-line2" {...fieldAria("addressLine2", e.addressLine2?.message)} {...form.register("addressLine2")} />
      </Field>
      <Field id="city" label="City" optional error={e.city?.message}>
        <Input autoComplete="address-level2" {...fieldAria("city", e.city?.message)} {...form.register("city")} />
      </Field>
      <Field id="region" label="State / province / county" optional error={e.region?.message}>
        <Input autoComplete="address-level1" {...fieldAria("region", e.region?.message)} {...form.register("region")} />
      </Field>
      <Field id="postalCode" label="ZIP / postal code" optional error={e.postalCode?.message}>
        <Input autoComplete="postal-code" {...fieldAria("postalCode", e.postalCode?.message)} {...form.register("postalCode")} />
      </Field>
      <Field id="country" label="Country" error={e.country?.message}>
        <NativeSelect
          autoComplete="country"
          {...fieldAria("country", e.country?.message)}
          {...country}
          onChange={(event) => {
            void country.onChange(event);
            if (syncCurrencyWithCountry) {
              form.setValue("currency", defaultCurrencyFor(event.target.value), { shouldDirty: true });
            }
          }}
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="currency" label="Currency" error={e.currency?.message} hint="Used for new quotes.">
        <NativeSelect {...fieldAria("currency", e.currency?.message, "Used for new quotes.")} {...form.register("currency")}>
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="defaultTaxRate" label="Default tax rate (%)" error={e.defaultTaxRate?.message} hint="Pre-filled on new line items. Use 0 if you do not charge tax.">
        <Input inputMode="decimal" {...fieldAria("defaultTaxRate", e.defaultTaxRate?.message, "x")} {...form.register("defaultTaxRate")} />
      </Field>
    </div>
  );
}
