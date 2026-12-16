"use server";

import { appUrl } from "@/lib/env";
import { redirect } from "next/navigation";
import { fail, ok, validationFailure, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  safeNextPath,
  signInSchema,
  signUpSchema,
} from "@/lib/validation/auth";

export async function signInAction(input: unknown): Promise<ActionResult | void> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });
  if (error) {
    if (error.code === "email_not_confirmed") {
      return fail("Please confirm your email address first. Check your inbox for the confirmation link.");
    }
    if (error.status === 429) {
      return fail("Too many attempts. Please wait a moment and try again.");
    }
    // Same message for unknown email and wrong password.
    return fail("Incorrect email or password.");
  }
  redirect(safeNextPath(parsed.data.next));
}

export async function signUpAction(input: unknown): Promise<ActionResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      // Used only by Supabase's default email template (hosted free tier,
      // where custom templates are unavailable). Our own templates link to
      // /auth/confirm with a token hash and ignore this.
      emailRedirectTo: `${appUrl()}/auth/confirm?next=/onboarding`,
    },
  });
  if (error) {
    if (error.status === 429) {
      return fail("Too many attempts. Please wait a moment and try again.");
    }
    if (error.code === "weak_password") {
      return fail("Please choose a stronger password.", { password: "Choose a stronger password" });
    }
    return fail("We could not create your account. Please try again.");
  }
  // Identical response whether or not the address was already registered.
  return ok(undefined, "Check your email for a link to confirm your account.");
}

export async function forgotPasswordAction(input: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${appUrl()}/auth/confirm?next=/reset-password`,
  });
  if (error?.status === 429) {
    return fail("Too many attempts. Please wait a moment and try again.");
  }
  // Never reveal whether the address has an account.
  return ok(undefined, "If that address has an account, a reset link is on its way.");
}

export async function resetPasswordAction(input: unknown): Promise<ActionResult | void> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return fail("This reset link has expired. Request a new one.");
  }
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") {
      return fail("Choose a password you have not used before.", { password: "Choose a different password" });
    }
    return fail("We could not update your password. Please try again.");
  }
  redirect("/dashboard");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
