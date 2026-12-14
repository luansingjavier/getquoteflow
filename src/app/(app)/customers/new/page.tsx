import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { createCustomerAction } from "../actions";
import { CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "New customer" };

export default function NewCustomerPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewCustomerContent />
    </Suspense>
  );
}

async function NewCustomerContent() {
  await requireOrg();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="New customer" />
      <div className="rounded-xl border border-border bg-card p-5">
        <CustomerForm action={createCustomerAction} submitLabel="Add customer" cancelHref="/customers" />
      </div>
    </div>
  );
}
