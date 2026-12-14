import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Pencil } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireOrg } from "@/lib/auth/session";
import { LocalDateTime } from "@/components/shared/local-date-time";
import { formatDate, localeFor } from "@/lib/domain/locale";
import { formatMoney } from "@/lib/domain/money";
import { trimDecimal } from "@/lib/domain/quote-document";
import { emailConfig } from "@/lib/env";
import { publicQuoteUrl } from "@/lib/services/public-quote";
import { getQuoteDetail, type FollowUp, type QuoteEvent } from "@/lib/services/quotes";
import { uuidSchema } from "@/lib/validation/customer";
import {
  CopyLinkButton, DeleteQuoteButton, DuplicateQuoteButton, RecordResponseButtons, SendQuoteButton,
} from "./quote-actions";

export const metadata: Metadata = { title: "Quote" };

const EVENT_LABELS: Record<string, string> = {
  created: "Draft created",
  sent: "Sent to customer",
  viewed: "Viewed by customer",
  accepted: "Accepted",
  rejected: "Rejected",
  expired: "Expired",
  email_sent: "Quote email delivered to provider",
  email_failed: "Quote email failed",
  reminder_sent: "Reminder email sent",
  reminder_failed: "Reminder email failed",
};

const ACTOR_LABELS: Record<QuoteEvent["actor"], string> = { user: "Team", customer: "Customer", system: "Automatic" };

const FOLLOW_UP_STATUS: Record<FollowUp["status"], string> = {
  pending: "Scheduled", processing: "Sending", sent: "Sent", failed: "Failed", cancelled: "Cancelled",
};

export default function QuotePage(props: PageProps<"/quotes/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <QuoteContent {...props} />
    </Suspense>
  );
}

async function QuoteContent({ params }: PageProps<"/quotes/[id]">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const detail = await getQuoteDetail(ctx, id);
  if (!detail) notFound();

  const { quotation: q, customer, items, events, followUps } = detail;
  const locale = localeFor(ctx.organization.country);
  const money = (v: number | string) => formatMoney(v, q.currency, locale);
  const isDraft = q.status === "draft";
  const isOpen = q.status === "sent" || q.status === "viewed";
  const publicUrl = isDraft ? null : publicQuoteUrl(q.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Quote ${q.number}`}
        description={q.title || undefined}
        actions={
          <>
            {isDraft ? (
              <>
                <SendQuoteButton id={q.id} number={q.number} customerName={customer.name} customerEmail={customer.email} emailEnabled={emailConfig() !== null} />
                <Link href={`/quotes/${q.id}/edit`} className={buttonVariants({ variant: "outline", size: "lg" })}>
                  <Pencil aria-hidden /> Edit
                </Link>
              </>
            ) : null}
            {publicUrl ? <CopyLinkButton url={publicUrl} label="Copy customer link" /> : null}
            {isOpen ? <RecordResponseButtons id={q.id} number={q.number} /> : null}
            <a href={`/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Download aria-hidden /> PDF
            </a>
            <DuplicateQuoteButton id={q.id} />
            {isDraft ? <DeleteQuoteButton id={q.id} number={q.number} /> : null}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Summary" className="rounded-xl border border-border bg-card p-5">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div><dt className="text-xs font-medium text-muted-foreground">Status</dt><dd className="mt-1"><StatusBadge status={q.status} /></dd></div>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Customer</dt>
                <dd className="mt-0.5 text-sm"><Link href={`/customers/${customer.id}`} className="text-primary hover:underline">{customer.name}</Link></dd>
              </div>
              <div><dt className="text-xs font-medium text-muted-foreground">Issued</dt><dd className="mt-0.5 text-sm">{formatDate(q.issue_date, locale)}</dd></div>
              <div><dt className="text-xs font-medium text-muted-foreground">Valid until</dt><dd className="mt-0.5 text-sm">{formatDate(q.expiry_date, locale)}</dd></div>
            </dl>
            {q.status === "accepted" || q.status === "rejected" ? (
              <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-sm">
                {q.status === "accepted" ? "Accepted" : "Rejected"}
                {q.response_name ? <> by <span className="font-medium">{q.response_name}</span></> : " (recorded by your team)"}
                {q.responded_at ? <> on <LocalDateTime iso={q.responded_at} locale={locale} /></> : null}.
                {q.response_note ? <span className="mt-1 block whitespace-pre-wrap text-muted-foreground">“{q.response_note}”</span> : null}
              </p>
            ) : null}
          </section>

          <section aria-labelledby="line-items" className="rounded-xl border border-border bg-card">
            <h2 id="line-items" className="border-b border-border px-5 py-3 text-sm font-semibold">Line items</h2>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm whitespace-pre-wrap">{item.description}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      {trimDecimal(String(item.quantity))}{item.unit ? ` ${item.unit}` : ""} × {money(item.unit_price)}
                      {Number(item.discount_percent) > 0 ? ` · ${trimDecimal(String(item.discount_percent))}% off` : ""}
                      {` · tax ${trimDecimal(String(item.tax_rate))}%`}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-medium tabular-nums">{money(item.line_total)}</p>
                </li>
              ))}
            </ul>
            <dl className="space-y-1.5 border-t border-border px-5 py-4 text-sm sm:ml-auto sm:max-w-xs">
              <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{money(q.subtotal)}</dd></div>
              {q.discount_type !== "none" ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Discount{q.discount_type === "percent" ? ` (${trimDecimal(String(q.discount_value))}%)` : ""}</dt>
                  <dd className="tabular-nums">−{money(q.discount_total)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular-nums">{money(q.tax_total)}</dd></div>
              <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(q.total)}</dd></div>
            </dl>
          </section>

          {q.notes || q.terms || q.internal_notes ? (
            <section aria-label="Notes" className="space-y-4 rounded-xl border border-border bg-card p-5">
              {q.notes ? <div><h2 className="text-xs font-medium text-muted-foreground">Notes for the customer</h2><p className="mt-1 text-sm whitespace-pre-wrap">{q.notes}</p></div> : null}
              {q.terms ? <div><h2 className="text-xs font-medium text-muted-foreground">Terms</h2><p className="mt-1 text-sm whitespace-pre-wrap">{q.terms}</p></div> : null}
              {q.internal_notes ? (
                <div className="rounded-lg bg-amber-50 p-3">
                  <h2 className="text-xs font-medium text-amber-800">Internal notes — not shown to the customer</h2>
                  <p className="mt-1 text-sm whitespace-pre-wrap text-amber-950">{q.internal_notes}</p>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside className="space-y-6">
          <section aria-labelledby="activity" className="rounded-xl border border-border bg-card p-5">
            <h2 id="activity" className="mb-3 text-sm font-semibold">History</h2>
            <ol className="space-y-3">
              {events.map((event) => (
                <li key={event.id} className="text-sm">
                  <p>{EVENT_LABELS[event.type] ?? event.type}</p>
                  <p className="text-xs text-muted-foreground">{ACTOR_LABELS[event.actor]} · <LocalDateTime iso={event.created_at} locale={locale} /></p>
                </li>
              ))}
            </ol>
          </section>

          {followUps.length > 0 ? (
            <section aria-labelledby="emails" className="rounded-xl border border-border bg-card p-5">
              <h2 id="emails" className="mb-3 text-sm font-semibold">Emails and reminders</h2>
              <ul className="space-y-3">
                {followUps.map((f) => (
                  <li key={f.id} className="text-sm">
                    <p className="flex items-center justify-between gap-2">
                      <span>{f.kind === "delivery" ? "Quote email" : "Reminder"}</span>
                      <span className={f.status === "failed" ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{FOLLOW_UP_STATUS[f.status]}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {f.status === "sent" && f.sent_at ? "Sent " : f.status === "pending" ? "Due " : "Was due "}
                      <LocalDateTime iso={f.status === "sent" && f.sent_at ? f.sent_at : f.scheduled_for} locale={locale} />
                    </p>
                    {f.status === "failed" || (f.status === "pending" && f.last_error) ? (
                      <p className="text-xs text-destructive">Last attempt failed{f.status === "pending" ? "; will retry" : ""}.</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
