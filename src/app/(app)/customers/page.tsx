import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import Link from "next/link";
import { Plus, Search, Users } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireOrg } from "@/lib/auth/session";
import { listCustomers } from "@/lib/services/customers";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Customers" };

export default function CustomersPage(props: PageProps<"/customers">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CustomersContent {...props} />
    </Suspense>
  );
}

async function CustomersContent({ searchParams }: PageProps<"/customers">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const search = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const archived = sp.view === "archived";
  const customers = await listCustomers(ctx, { search, archived });

  const tab = (label: string, isArchived: boolean) => (
    <Link
      href={{ pathname: "/customers", query: { ...(search ? { q: search } : {}), ...(isArchived ? { view: "archived" } : {}) } }}
      aria-current={archived === isArchived ? "page" : undefined}
      className={cn(
        "rounded-md px-2.5 py-1 text-sm font-medium",
        archived === isArchived ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="The people and businesses you send quotes to."
        actions={
          <Link href="/customers/new" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden /> New customer
          </Link>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form action="/customers" role="search" className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" name="q" defaultValue={search} placeholder="Search name, company, email…" aria-label="Search customers" className="bg-background pl-8" />
          {archived ? <input type="hidden" name="view" value="archived" /> : null}
        </form>
        <div className="flex w-fit gap-1 rounded-lg bg-muted p-1" role="navigation" aria-label="Customer view">
          {tab("Active", false)}
          {tab("Archived", true)}
        </div>
      </div>

      {customers.length === 0 ? (
        search ? (
          <EmptyState icon={Search} title="No customers match your search" description={`Nothing found for “${search}”.`} action={<Link href={archived ? "/customers?view=archived" : "/customers"} className={buttonVariants({ variant: "outline" })}>Clear search</Link>} />
        ) : archived ? (
          <EmptyState icon={Users} title="No archived customers" description="Customers you archive are kept here with their quote history." />
        ) : (
          <EmptyState icon={Users} title="Add your first customer" description="Customers hold the contact details that appear on each quote." action={<Link href="/customers/new" className={buttonVariants()}><Plus aria-hidden /> New customer</Link>} />
        )
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden sm:table-cell">Email</TableHead>
                <TableHead className="hidden md:table-cell">Phone</TableHead>
                <TableHead className="hidden lg:table-cell">City</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/customers/${c.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                      {c.name}
                    </Link>
                    {c.company ? <div className="text-xs text-muted-foreground">{c.company}</div> : null}
                    <div className="text-xs text-muted-foreground sm:hidden">{c.email}</div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{c.email || "—"}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{c.phone || "—"}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{c.city || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
