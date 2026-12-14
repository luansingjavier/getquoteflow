"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { FormError } from "@/components/forms/field";
import { OrganizationFields } from "@/components/forms/organization-fields";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { organizationProfileSchema, type OrganizationProfileValues } from "@/lib/validation/organization";
import { createOrganizationAction } from "./actions";

export function OnboardingForm({ defaultEmail }: { defaultEmail: string }) {
  const form = useForm<OrganizationProfileValues>({
    resolver: zodResolver(organizationProfileSchema),
    defaultValues: {
      name: "", email: defaultEmail, phone: "", addressLine1: "", addressLine2: "",
      city: "", region: "", postalCode: "", country: "US", currency: "USD", defaultTaxRate: "0",
    },
  });
  const { onSubmit, pending, error } = useActionForm(form, createOrganizationAction);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormError message={error} />
      <OrganizationFields form={form} syncCurrencyWithCountry />
      <div className="flex justify-end">
        <SubmitButton pending={pending} size="lg">Create workspace</SubmitButton>
      </div>
    </form>
  );
}
