"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Field, fieldAria, FormError } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { Input } from "@/components/ui/input";
import { signInSchema, type SignInValues } from "@/lib/validation/auth";
import { signInAction } from "../actions";

export function LoginForm() {
  const params = useSearchParams();
  const linkError =
    params.get("error") === "link"
      ? "That link is invalid or has expired. Sign in, or request a new link."
      : null;

  const form = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "", next: params.get("next") ?? undefined },
  });
  const { onSubmit, pending, error } = useActionForm(form, signInAction);
  const errors = form.formState.errors;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormError message={error ?? linkError} />
      <Field id="email" label="Email" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          {...fieldAria("email", errors.email?.message)}
          {...form.register("email")}
        />
      </Field>
      <Field id="password" label="Password" error={errors.password?.message}>
        <Input
          type="password"
          autoComplete="current-password"
          {...fieldAria("password", errors.password?.message)}
          {...form.register("password")}
        />
      </Field>
      <SubmitButton pending={pending} size="lg" className="w-full">
        Sign in
      </SubmitButton>
      <div className="flex items-center justify-between text-sm">
        <Link href="/forgot-password" className="text-primary hover:underline">
          Forgot password?
        </Link>
        <Link href="/register" className="text-primary hover:underline">
          Create an account
        </Link>
      </div>
    </form>
  );
}
