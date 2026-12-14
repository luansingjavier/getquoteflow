import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import Link from "next/link";
import { FileText, Plus, Search } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireOrg } from "@/lib/auth/session";
import { formatDate, localeFor } from "@/lib/domain/locale";
import { formatMoney } from "@/lib/domain/money";
import { isQuoteStatus, QUOTE_STATUS_LABELS, QUOTE_STATUSES } from "@/lib/domain/quote-status";
import { listQuotes } from "@/lib/services/quotes";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Quotes" };

export default function QuotesPage(props: PageProps<"/quotes">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <QuotesContent {...props} />
    </Suspense>
  );
}

async function QuotesContent({ searchParams }: PageProps<"/quotes">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const search = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const status = isQuoteStatus(sp.status) ? sp.status : undefined;
  const quotes = await listQuotes(ctx, { search, status });
  const locale = localeFor(ctx.organization.country);

  const filterLink = (label: string, value?: string) => (
    <Link
      key={label}
      href={{ pathname: "/quotes", query: { ...(search ? { q: search } : {}), ...(value ? { status: value } : {}) } }}
      aria-current={status === value ? "page" : undefined}
      className={cn(
        "rounded-md px-2.5 py-1 text-sm font-medium whitespace-nowrap max-md:py-2",
        status === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quotes"
        description="Create, send and track your quotations."
        actions={
          <Link href="/quotes/new" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden /> New quote
          </Link>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <form action="/quotes" role="search" className="relative w-full lg:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" name="q" defaultValue={search} placeholder="Search number, title, customer…" aria-label="Search quotes" className="bg-background pl-8" />
          {status ? <input type="hidden" name="status" value={status} /> : null}
        </form>
        <nav aria-label="Filter by status" className="-mx-1 overflow-x-auto px-1">
          <div className="flex w-fit gap-1 rounded-lg bg-muted p-1">
            {filterLink("All")}
            {QUOTE_STATUSES.map((s) => filterLink(QUOTE_STATUS_LABELS[s], s))}
          </div>
        </nav>
      </div>

      {quotes.length === 0 ? (
        search || status ? (
          <EmptyState icon={Search} title="No quotes match" description="Try a different search or status filter." action={<Link href="/quotes" className={buttonVariants({ variant: "outline" })}>Clear filters</Link>} />
        ) : (
          <EmptyState icon={FileText} title="Create your first quote" description="Add line items, save a draft, then send it to your customer with a link." action={<Link href="/quotes/new" className={buttonVariants()}><Plus aria-hidden /> New quote</Link>} />
        )
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quote</TableHead>
                <TableHead className="hidden sm:table-cell">Customer</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Issued</TableHead>
                <TableHead className="hidden lg:table-cell">Valid until</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotes.map((q) => (
                <TableRow key={q.id}>
                  <TableCell>
                    <Link href={`/quotes/${q.id}`} className="inline-block py-1 font-medium hover:text-primary hover:underline">{q.number}</Link>
                    {q.title ? <div className="max-w-56 truncate text-xs text-muted-foreground">{q.title}</div> : null}
                    <div className="text-xs text-muted-foreground sm:hidden">{q.customers.name}</div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Link href={`/customers/${q.customers.id}`} className="hover:text-primary hover:underline">{q.customers.name}</Link>
                  </TableCell>
                  <TableCell><StatusBadge status={q.status} /></TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{formatDate(q.issue_date, locale)}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{formatDate(q.expiry_date, locale)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(q.total, q.currency, locale)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
