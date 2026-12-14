import type { Metadata } from "next";
import { ResetPasswordForm } from "./reset-form";

export const metadata: Metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <>
      <h1 className="text-lg font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        You are signed in through your reset link. Set a new password to finish.
      </p>
      <ResetPasswordForm />
    </>
  );
}
