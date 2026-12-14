import type { Metadata } from "next";
import { ForgotPasswordForm } from "./forgot-form";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-lg font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        Enter your email and we will send you a link to choose a new password.
      </p>
      <ForgotPasswordForm />
    </>
  );
}
