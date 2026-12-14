import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-lg font-semibold tracking-tight">Sign in</h1>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        Welcome back. Enter your details to continue.
      </p>
      <Suspense fallback={<div className="h-56" aria-hidden />}>
        <LoginForm />
      </Suspense>
    </>
  );
}
