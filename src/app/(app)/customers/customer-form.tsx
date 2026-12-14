"use client";

import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Field, fieldAria, FormError, NativeSelect } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import { COUNTRIES } from "@/lib/domain/locale";
import { customerSchema, type CustomerValues } from "@/lib/validation/customer";

export const EMPTY_CUSTOMER: CustomerValues = {
  name: "", company: "", email: "", phone: "", addressLine1: "", addressLine2: "",
  city: "", region: "", postalCode: "", country: "", notes: "",
};

export function CustomerForm({
  defaultValues = EMPTY_CUSTOMER,
  action,
  submitLabel,
  cancelHref,
}: {
  defaultValues?: CustomerValues;
  action: (values: CustomerValues) => Promise<ActionResult | void>;
  submitLabel: string;
  cancelHref: string;
}) {
  const form = useForm<CustomerValues>({ resolver: zodResolver(customerSchema), defaultValues });
  const { onSubmit, pending, error } = useActionForm(form, action);
  const e = form.formState.errors;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="name" label="Name" error={e.name?.message}>
          <Input autoComplete="off" {...fieldAria("name", e.name?.message)} {...form.register("name")} />
        </Field>
        <Field id="company" label="Company" optional error={e.company?.message}>
          <Input autoComplete="off" {...fieldAria("company", e.company?.message)} {...form.register("company")} />
        </Field>
        <Field id="email" label="Email" optional error={e.email?.message} hint="Needed to email quotes and reminders.">
          <Input type="email" autoComplete="off" {...fieldAria("email", e.email?.message, "x")} {...form.register("email")} />
        </Field>
        <Field id="phone" label="Phone" optional error={e.phone?.message}>
          <Input type="tel" autoComplete="off" {...fieldAria("phone", e.phone?.message)} {...form.register("phone")} />
        </Field>
        <Field id="addressLine1" label="Address" optional error={e.addressLine1?.message} className="sm:col-span-2">
          <Input autoComplete="off" {...fieldAria("addressLine1", e.addressLine1?.message)} {...form.register("addressLine1")} />
        </Field>
        <Field id="addressLine2" label="Address line 2" optional error={e.addressLine2?.message} className="sm:col-span-2">
          <Input autoComplete="off" {...fieldAria("addressLine2", e.addressLine2?.message)} {...form.register("addressLine2")} />
        </Field>
        <Field id="city" label="City" optional error={e.city?.message}>
          <Input autoComplete="off" {...fieldAria("city", e.city?.message)} {...form.register("city")} />
        </Field>
        <Field id="region" label="State / province / county" optional error={e.region?.message}>
          <Input autoComplete="off" {...fieldAria("region", e.region?.message)} {...form.register("region")} />
        </Field>
        <Field id="postalCode" label="ZIP / postal code" optional error={e.postalCode?.message}>
          <Input autoComplete="off" {...fieldAria("postalCode", e.postalCode?.message)} {...form.register("postalCode")} />
        </Field>
        <Field id="country" label="Country" optional error={e.country?.message}>
          <NativeSelect {...fieldAria("country", e.country?.message)} {...form.register("country")}>
            <option value="">—</option>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="notes" label="Internal notes" optional error={e.notes?.message} hint="Only your team sees these. Never shown to the customer." className="sm:col-span-2">
          <Textarea rows={4} {...fieldAria("notes", e.notes?.message, "x")} {...form.register("notes")} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Link href={cancelHref} className={buttonVariants({ variant: "outline", size: "lg" })}>Cancel</Link>
        <SubmitButton pending={pending} size="lg">{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
