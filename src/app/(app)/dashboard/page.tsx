import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireOrg } from "@/lib/auth/session";
import { DASHBOARD_PERIODS, resolvePeriod } from "@/lib/domain/dashboard";
import { LocalDateTime } from "@/components/shared/local-date-time";
import { localeFor } from "@/lib/domain/locale";
import { formatMoney } from "@/lib/domain/money";
import { QUOTE_STATUS_LABELS, QUOTE_STATUSES } from "@/lib/domain/quote-status";
import { getDashboardSummary, listRecentActivity, listRecentQuotes } from "@/lib/services/dashboard";
import { cn } from "@/lib/utils";
import { ValueChart } from "./value-chart";

export const metadata: Metadata = { title: "Dashboard" };

function monthLabel(month: string, locale: string) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export default function DashboardPage(props: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent {...props} />
    </Suspense>
  );
}

async function DashboardContent({ searchParams }: PageProps<"/dashboard">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const period = resolvePeriod(sp.period);

  const [summary, recentQuotes, activity] = await Promise.all([
    getDashboardSummary(ctx, period.days),
    listRecentQuotes(ctx),
    listRecentActivity(ctx),
  ]);
  const locale = localeFor(ctx.organization.country);
  const money = (v: string | number, currency = summary.currency) => formatMoney(v, currency, locale);

  if (recentQuotes.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" description={ctx.organization.name} />
        <EmptyState
          icon={FileText}
          title="Send your first quote"
          description="Add a customer, build a quote and share it with a link. Your numbers will appear here."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/quotes/new" className={buttonVariants()}><Plus aria-hidden /> New quote</Link>
              <Link href="/help" className={buttonVariants({ variant: "outline" })}>Watch the 2-minute tutorial</Link>
            </div>
          }
        />
      </div>
    );
  }

  const cards = [
    { label: "Quotes", value: String(summary.totalQuotes), hint: `${summary.counts.draft} draft · ${summary.counts.sent + summary.counts.viewed} awaiting response` },
    { label: "Quoted value", value: money(summary.quotedValue), hint: "All quotes sent to customers" },
    { label: "Pending value", value: money(summary.pendingValue), hint: "Sent or viewed, no response yet" },
    { label: "Accepted value", value: money(summary.acceptedValue), hint: `${summary.counts.accepted} accepted` },
    {
      label: "Conversion rate",
      value: summary.conversionRate === null ? "—" : `${summary.conversionRate}%`,
      hint: summary.conversionRate === null ? "No quotes with an outcome yet" : `${summary.counts.accepted} accepted of ${summary.decidedCount} with an outcome`,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={ctx.organization.name}
        actions={
          <Link href="/quotes/new" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden /> New quote
          </Link>
        }
      />

      <nav aria-label="Period" className="-mx-1 overflow-x-auto px-1">
        <div className="flex w-fit gap-1 rounded-lg bg-muted p-1">
          {DASHBOARD_PERIODS.map((p) => (
            <Link
              key={p.id}
              href={p.id === "all" ? "/dashboard" : `/dashboard?period=${p.id}`}
              aria-current={p.id === period.id ? "page" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1 text-sm font-medium whitespace-nowrap max-md:py-2",
                p.id === period.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
            </Link>
          ))}
        </div>
      </nav>

      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((card) => (
          <div key={card.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">{card.label}</p>
            <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{card.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{card.hint}</p>
          </div>
        ))}
      </section>
      {summary.otherCurrencyCount > 0 ? (
        <p className="text-xs text-muted-foreground">
          Values are in {summary.currency}. {summary.otherCurrencyCount} quote{summary.otherCurrencyCount === 1 ? "" : "s"} in another currency {summary.otherCurrencyCount === 1 ? "is" : "are"} counted but not included in the amounts.
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <section aria-labelledby="chart" className="rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <h2 id="chart" className="text-sm font-semibold">Quoted vs accepted value</h2>
          <p className="mb-4 text-xs text-muted-foreground">By month created, last 6 months</p>
          <ValueChart
            currency={summary.currency}
            locale={locale}
            data={summary.monthly.map((m) => ({ label: monthLabel(m.month, locale), quoted: Number(m.quoted), accepted: Number(m.accepted) }))}
          />
        </section>

        <section aria-labelledby="by-status" className="rounded-xl border border-border bg-card p-5">
          <h2 id="by-status" className="mb-3 text-sm font-semibold">Quotes by status</h2>
          <ul className="space-y-2.5">
            {QUOTE_STATUSES.map((status) => (
              <li key={status}>
                <Link href={`/quotes?status=${status}`} className="group flex items-center justify-between gap-3 text-sm">
                  <StatusBadge status={status} />
                  <span className="tabular-nums group-hover:text-primary group-hover:underline" aria-label={`${summary.counts[status]} ${QUOTE_STATUS_LABELS[status]}`}>
                    {summary.counts[status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="recent-quotes" className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-5 py-3">
            <h2 id="recent-quotes" className="text-sm font-semibold">Recent quotes</h2>
            <Link href="/quotes" className="text-xs text-primary hover:underline">View all</Link>
          </div>
          <ul className="divide-y divide-border">
            {recentQuotes.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <Link href={`/quotes/${q.id}`} className="text-sm font-medium hover:text-primary hover:underline">{q.number}</Link>
                  <p className="truncate text-xs text-muted-foreground">{q.customers.name}{q.title ? ` · ${q.title}` : ""}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <StatusBadge status={q.status} />
                  <span className="w-24 text-right text-sm tabular-nums">{money(q.total, q.currency)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="recent-activity" className="rounded-xl border border-border bg-card">
          <h2 id="recent-activity" className="border-b border-border px-5 py-3 text-sm font-semibold">Recent activity</h2>
          <ul className="divide-y divide-border">
            {activity.map((a) => {
              const href = a.entity_id && a.entity_type === "quotation" ? `/quotes/${a.entity_id}` : a.entity_id && a.entity_type === "customer" ? `/customers/${a.entity_id}` : null;
              return (
                <li key={a.id} className="px-5 py-3">
                  <p className="text-sm">{href ? <Link href={href} className="hover:text-primary hover:underline">{a.summary}</Link> : a.summary}</p>
                  <p className="text-xs text-muted-foreground"><LocalDateTime iso={a.created_at} locale={locale} /></p>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
