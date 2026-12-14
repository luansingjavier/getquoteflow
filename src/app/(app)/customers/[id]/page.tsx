import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Pencil, Plus } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireOrg } from "@/lib/auth/session";
import { countryName, formatDate, localeFor } from "@/lib/domain/locale";
import { formatMoney } from "@/lib/domain/money";
import { getCustomer, listCustomerQuotes } from "@/lib/services/customers";
import { uuidSchema } from "@/lib/validation/customer";
import { CustomerActions } from "./customer-actions";

export const metadata: Metadata = { title: "Customer" };

export default function CustomerPage(props: PageProps<"/customers/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CustomerContent {...props} />
    </Suspense>
  );
}

async function CustomerContent({ params }: PageProps<"/customers/[id]">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const customer = await getCustomer(ctx, id);
  if (!customer) notFound();
  const quotes = await listCustomerQuotes(ctx, customer.id);
  const locale = localeFor(ctx.organization.country);

  const address = [
    customer.address_line1, customer.address_line2,
    [customer.city, customer.region, customer.postal_code].filter(Boolean).join(", "),
    countryName(customer.country),
  ].filter(Boolean);

  const detail = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words text-foreground">{value || "—"}</dd>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={customer.name}
        description={[customer.company, customer.archived_at ? "Archived" : null].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {!customer.archived_at ? (
              <Link href={`/quotes/new?customer=${customer.id}`} className={buttonVariants({ size: "lg" })}>
                <Plus aria-hidden /> New quote
              </Link>
            ) : null}
            <Link href={`/customers/${customer.id}/edit`} className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Pencil aria-hidden /> Edit
            </Link>
            <CustomerActions id={customer.id} name={customer.name} archived={Boolean(customer.archived_at)} />
          </>
        }
      />

      <section aria-label="Contact details" className="rounded-xl border border-border bg-card p-5">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {detail("Email", customer.email ? <a className="text-primary hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a> : null)}
          {detail("Phone", customer.phone ? <a className="text-primary hover:underline" href={`tel:${customer.phone}`}>{customer.phone}</a> : null)}
          {detail("Address", address.length ? address.map((line, i) => <span key={i} className="block">{line}</span>) : null)}
          <div className="sm:col-span-2 lg:col-span-3">
            {detail("Internal notes", customer.notes ? <span className="whitespace-pre-wrap">{customer.notes}</span> : null)}
          </div>
        </dl>
      </section>

      <section aria-labelledby="history" className="space-y-3">
        <h2 id="history" className="text-sm font-semibold text-foreground">Quotation history</h2>
        {quotes.length === 0 ? (
          <EmptyState icon={FileText} title="No quotes yet" description="Quotes you create for this customer appear here." />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quote</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Issued</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quotes.map((q) => (
                  <TableRow key={q.id}>
                    <TableCell>
                      <Link href={`/quotes/${q.id}`} className="font-medium hover:text-primary hover:underline">{q.number}</Link>
                      {q.title ? <div className="text-xs text-muted-foreground">{q.title}</div> : null}
                    </TableCell>
                    <TableCell><StatusBadge status={q.status} /></TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(q.issue_date, locale)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(q.total, q.currency, locale)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
