import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import Link from "next/link";
import { Plus, Users } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requireOrg } from "@/lib/auth/session";
import { localeFor } from "@/lib/domain/locale";
import { trimDecimal } from "@/lib/domain/quote-document";
import { listCustomerOptions } from "@/lib/services/customers";
import { addDays, todayUtc } from "@/lib/services/quotes";
import { saveQuoteAction } from "../actions";
import { QuoteForm } from "../quote-form";

export const metadata: Metadata = { title: "New quote" };

export default function NewQuotePage(props: PageProps<"/quotes/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewQuoteContent {...props} />
    </Suspense>
  );
}

async function NewQuoteContent({ searchParams }: PageProps<"/quotes/new">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const customers = await listCustomerOptions(ctx);
  const org = ctx.organization;

  if (customers.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="New quote" />
        <EmptyState
          icon={Users}
          title="Add a customer first"
          description="Every quote is addressed to a customer. Add one, then come back to build the quote."
          action={<Link href="/customers/new" className={buttonVariants()}><Plus aria-hidden /> New customer</Link>}
        />
      </div>
    );
  }

  const requested = typeof sp.customer === "string" ? sp.customer : "";
  const today = todayUtc();
  const taxRate = trimDecimal(String(org.default_tax_rate));

  return (
    <div className="space-y-6">
      <PageHeader title="New quote" description="Build the quote, then save it as a draft." />
      <QuoteForm
        customers={customers}
        currency={org.currency}
        locale={localeFor(org.country)}
        defaultTaxRate={taxRate}
        action={saveQuoteAction.bind(null, null)}
        cancelHref="/quotes"
        submitLabel="Save draft"
        defaultValues={{
          customerId: customers.some((c) => c.id === requested) ? requested : "",
          title: "",
          issueDate: today,
          expiryDate: addDays(today, org.default_validity_days),
          notes: "",
          terms: org.default_terms,
          internalNotes: "",
          discountType: "none",
          discountValue: "",
          items: [{ description: "", quantity: "1", unit: "", unitPrice: "", discountPercent: "", taxRate }],
        }}
      />
    </div>
  );
}
