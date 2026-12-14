import type { Metadata } from "next";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-lg font-semibold tracking-tight">Create your account</h1>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        Start sending professional quotes in minutes.
      </p>
      <RegisterForm />
    </>
  );
}
