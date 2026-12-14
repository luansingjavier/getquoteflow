import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { getCustomer } from "@/lib/services/customers";
import { uuidSchema } from "@/lib/validation/customer";
import { updateCustomerAction } from "../../actions";
import { CustomerForm } from "../../customer-form";

export const metadata: Metadata = { title: "Edit customer" };

export default function EditCustomerPage(props: PageProps<"/customers/[id]/edit">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditCustomerContent {...props} />
    </Suspense>
  );
}

async function EditCustomerContent({ params }: PageProps<"/customers/[id]/edit">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const customer = await getCustomer(ctx, id);
  if (!customer) notFound();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Edit customer" description={customer.name} />
      <div className="rounded-xl border border-border bg-card p-5">
        <CustomerForm
          action={updateCustomerAction.bind(null, customer.id)}
          submitLabel="Save changes"
          cancelHref={`/customers/${customer.id}`}
          defaultValues={{
            name: customer.name, company: customer.company, email: customer.email, phone: customer.phone,
            addressLine1: customer.address_line1, addressLine2: customer.address_line2, city: customer.city,
            region: customer.region, postalCode: customer.postal_code, country: customer.country, notes: customer.notes,
          }}
        />
      </div>
    </div>
  );
}
