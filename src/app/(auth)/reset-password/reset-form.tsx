"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Field, fieldAria, FormError } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { Input } from "@/components/ui/input";
import { resetPasswordSchema, type ResetPasswordValues } from "@/lib/validation/auth";
import { resetPasswordAction } from "../actions";

export function ResetPasswordForm() {
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });
  const { onSubmit, pending, error } = useActionForm(form, resetPasswordAction);
  const errors = form.formState.errors;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormError message={error} />
      <Field id="password" label="New password" error={errors.password?.message} hint="At least 8 characters.">
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldAria("password", errors.password?.message, "At least 8 characters.")}
          {...form.register("password")}
        />
      </Field>
      <Field id="confirm" label="Confirm new password" error={errors.confirm?.message}>
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldAria("confirm", errors.confirm?.message)}
          {...form.register("confirm")}
        />
      </Field>
      <SubmitButton pending={pending} size="lg" className="w-full">
        Update password
      </SubmitButton>
    </form>
  );
}
