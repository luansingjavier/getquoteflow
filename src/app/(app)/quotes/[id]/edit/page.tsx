import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { localeFor } from "@/lib/domain/locale";
import { trimDecimal } from "@/lib/domain/quote-document";
import { listCustomerOptions } from "@/lib/services/customers";
import { getQuoteDetail } from "@/lib/services/quotes";
import { uuidSchema } from "@/lib/validation/customer";
import { saveQuoteAction } from "../../actions";
import { QuoteForm } from "../../quote-form";

export const metadata: Metadata = { title: "Edit quote" };

const fixed2 = (v: number | string) => Number(v).toFixed(2);

export default function EditQuotePage(props: PageProps<"/quotes/[id]/edit">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditQuoteContent {...props} />
    </Suspense>
  );
}

async function EditQuoteContent({ params }: PageProps<"/quotes/[id]/edit">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const detail = await getQuoteDetail(ctx, id);
  if (!detail) notFound();
  if (detail.quotation.status !== "draft") redirect(`/quotes/${id}`);

  const q = detail.quotation;
  const options = await listCustomerOptions(ctx);
  // Keep the current customer selectable even if it has since been archived.
  const customers = options.some((c) => c.id === detail.customer.id)
    ? options
    : [{ id: detail.customer.id, name: detail.customer.name, company: detail.customer.company, email: detail.customer.email }, ...options];

  return (
    <div className="space-y-6">
      <PageHeader title={`Edit ${q.number}`} description="Draft — not yet sent." />
      <QuoteForm
        customers={customers}
        currency={q.currency}
        locale={localeFor(ctx.organization.country)}
        defaultTaxRate={trimDecimal(String(ctx.organization.default_tax_rate))}
        action={saveQuoteAction.bind(null, q.id)}
        cancelHref={`/quotes/${q.id}`}
        submitLabel="Save changes"
        defaultValues={{
          customerId: q.customer_id,
          title: q.title,
          issueDate: q.issue_date,
          expiryDate: q.expiry_date ?? "",
          notes: q.notes,
          terms: q.terms,
          internalNotes: q.internal_notes,
          discountType: q.discount_type,
          discountValue: q.discount_type === "none" ? "" : trimDecimal(fixed2(q.discount_value)),
          items: detail.items.map((i) => ({
            description: i.description,
            quantity: trimDecimal(String(i.quantity)),
            unit: i.unit,
            unitPrice: fixed2(i.unit_price),
            discountPercent: Number(i.discount_percent) === 0 ? "" : trimDecimal(String(i.discount_percent)),
            taxRate: trimDecimal(String(i.tax_rate)),
          })),
        }}
      />
    </div>
  );
}
