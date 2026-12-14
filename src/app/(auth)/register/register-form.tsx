"use client";

import Link from "next/link";
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Field, fieldAria, FormError, FormNotice } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { Input } from "@/components/ui/input";
import { signUpSchema, type SignUpValues } from "@/lib/validation/auth";
import { signUpAction } from "../actions";

export function RegisterForm() {
  const [notice, setNotice] = useState<string | null>(null);
  const form = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: "", email: "", password: "" },
  });
  const { onSubmit, pending, error } = useActionForm(form, signUpAction, {
    onSuccess: (_data, message) => setNotice(message ?? "Check your email."),
  });
  const errors = form.formState.errors;

  if (notice) {
    return (
      <div className="space-y-4">
        <FormNotice message={notice} />
        <p className="text-sm text-muted-foreground">
          The link expires after an hour. Already confirmed?{" "}
          <Link href="/login" className="text-primary hover:underline">
            Sign in
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormError message={error} />
      <Field id="fullName" label="Your name" error={errors.fullName?.message}>
        <Input
          autoComplete="name"
          {...fieldAria("fullName", errors.fullName?.message)}
          {...form.register("fullName")}
        />
      </Field>
      <Field id="email" label="Work email" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          {...fieldAria("email", errors.email?.message)}
          {...form.register("email")}
        />
      </Field>
      <Field
        id="password"
        label="Password"
        error={errors.password?.message}
        hint="At least 8 characters."
      >
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldAria("password", errors.password?.message, "At least 8 characters.")}
          {...form.register("password")}
        />
      </Field>
      <SubmitButton pending={pending} size="lg" className="w-full">
        Create account
      </SubmitButton>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
