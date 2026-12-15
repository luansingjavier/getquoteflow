import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleCheck, CircleX, Clock, Download, FileQuestion } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LocalDateTime } from "@/components/shared/local-date-time";
import { formatDate, localeFor } from "@/lib/domain/locale";
import { formatMoney } from "@/lib/domain/money";
import { checkRateLimit, getPublicQuote, recordPublicView } from "@/lib/services/public-quote";
import { clientIp } from "@/lib/services/request";
import { ResponseForm } from "./response-form";

export const metadata: Metadata = {
  title: "Your quote",
  // Private link: keep it out of search engines and out of Referer headers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PublicQuotePage({ params }: PageProps<"/q/[token]">) {
  return (
    <div className="min-h-full flex-1 bg-muted/50 px-3 py-6 sm:px-4 sm:py-10">
      <div className="mx-auto w-full max-w-2xl">
        <Suspense fallback={<Skeleton className="h-[32rem] w-full rounded-xl" />}>
          <PublicQuote params={params} />
        </Suspense>
        <p className="mt-6 text-center text-xs text-muted-foreground">Powered by GetQuoteFlow</p>
      </div>
    </div>
  );
}

function Message({ icon: Icon, title, body }: { icon: typeof Clock; title: string; body: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-6 py-14 text-center">
      <Icon className="mx-auto size-8 text-muted-foreground" aria-hidden />
      <h1 className="mt-4 text-lg font-semibold">{title}</h1>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>
    </div>
  );
}

async function PublicQuote({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const allowed = await checkRateLimit(`view:ip:${await clientIp()}`, 60, 60);
  if (!allowed) {
    return <Message icon={Clock} title="Too many requests" body="Please wait a minute and reload this page." />;
  }

  const result = await getPublicQuote(token);
  if (!result) {
    return (
      <Message
        icon={FileQuestion}
        title="This quote is not available"
        body="The link may be incorrect or the quote may have been withdrawn. Please contact the business that sent it."
      />
    );
  }

  if (result.state === "open") {
    // First open moves the quote to "viewed". Never blocks rendering.
    await recordPublicView(token).catch((e) => console.error("[public-quote] could not record view:", e));
  }

  const { document: doc, state } = result;
  const locale = localeFor(doc.organization.country);
  const money = (v: string) => formatMoney(v, doc.quote.currency, locale);

  return (
    <article className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <header className="border-b border-border p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            {doc.organization.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- remote logo of unknown size; no optimisation needed
              <img src={doc.organization.logoUrl} alt={`${doc.organization.name} logo`} className="mb-3 max-h-12 max-w-40 object-contain" />
            ) : null}
            <p className="text-base font-semibold">{doc.organization.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {[doc.organization.phone, doc.organization.email].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Quote</p>
            <p className="text-base font-semibold">{doc.quote.number}</p>
          </div>
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-balance">
          {doc.quote.title || `Quote for ${doc.customer.name}`}
        </h1>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Prepared for</dt><dd className="font-medium">{doc.customer.name}</dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Issued</dt><dd>{formatDate(doc.quote.issueDate, locale)}</dd></div>
          {doc.quote.expiryDate ? (
            <div className="flex gap-1.5"><dt className="text-muted-foreground">Valid until</dt><dd>{formatDate(doc.quote.expiryDate, locale)}</dd></div>
          ) : null}
        </dl>
      </header>

      {state !== "open" ? (
        <div
          role="status"
          className={
            state === "accepted"
              ? "flex items-start gap-3 border-b border-emerald-200 bg-emerald-50 p-5 text-emerald-900 sm:px-6"
              : state === "rejected"
                ? "flex items-start gap-3 border-b border-border bg-muted p-5 sm:px-6"
                : "flex items-start gap-3 border-b border-amber-200 bg-amber-50 p-5 text-amber-900 sm:px-6"
          }
        >
          {state === "accepted" ? <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden /> : state === "rejected" ? <CircleX className="mt-0.5 size-5 shrink-0" aria-hidden /> : <Clock className="mt-0.5 size-5 shrink-0" aria-hidden />}
          <div className="text-sm">
            <p className="font-semibold">
              {state === "accepted" ? "This quote has been accepted" : state === "rejected" ? "This quote was declined" : "This quote has expired"}
            </p>
            <p className="mt-0.5">
              {state === "expired" ? (
                `It can no longer be accepted online. Contact ${doc.organization.name} for an updated quote.`
              ) : (
                <>
                  {doc.quote.responseName ? `Recorded for ${doc.quote.responseName}` : `Recorded by ${doc.organization.name}`}
                  {doc.quote.respondedAt ? <> on <LocalDateTime iso={doc.quote.respondedAt} locale={locale} /></> : null}.
                  {state === "accepted" ? ` ${doc.organization.name} will be in touch about next steps.` : ""}
                </>
              )}
            </p>
          </div>
        </div>
      ) : null}

      <section aria-label="Line items" className="p-5 sm:p-6">
        <ul className="divide-y divide-border">
          {doc.items.map((item, i) => (
            <li key={i} className="flex items-start justify-between gap-4 py-3 first:pt-0">
              <div className="min-w-0">
                <p className="text-sm whitespace-pre-wrap">{item.description}</p>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {item.quantity}{item.unit ? ` ${item.unit}` : ""} × {money(item.unitPrice)}
                  {Number(item.discountPercent) > 0 ? ` · ${item.discountPercent}% off` : ""}
                  {Number(item.taxRate) > 0 ? ` · tax ${item.taxRate}%` : ""}
                </p>
              </div>
              <p className="shrink-0 text-sm font-medium tabular-nums">{money(item.lineTotal)}</p>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{money(doc.quote.subtotal)}</dd></div>
          {doc.quote.discountLabel ? (
            <div className="flex justify-between"><dt className="text-muted-foreground">{doc.quote.discountLabel}</dt><dd className="tabular-nums">−{money(doc.quote.discountTotal)}</dd></div>
          ) : null}
          <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular-nums">{money(doc.quote.taxTotal)}</dd></div>
          <div className="flex items-baseline justify-between border-t border-border pt-3 text-lg font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(doc.quote.total)}</dd></div>
        </dl>
      </section>

      {doc.quote.notes || doc.quote.terms ? (
        <section aria-label="Notes and terms" className="space-y-4 border-t border-border p-5 sm:p-6">
          {doc.quote.notes ? <div><h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Notes</h2><p className="mt-1 text-sm whitespace-pre-wrap">{doc.quote.notes}</p></div> : null}
          {doc.quote.terms ? <div><h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Terms</h2><p className="mt-1 text-sm whitespace-pre-wrap">{doc.quote.terms}</p></div> : null}
        </section>
      ) : null}

      {state === "open" ? (
        <section aria-labelledby="respond" className="border-t border-border bg-muted/40 p-5 sm:p-6">
          <h2 id="respond" className="mb-4 text-base font-semibold">Respond to this quote</h2>
          <ResponseForm token={token} total={money(doc.quote.total)} defaultName={doc.customer.name} />
        </section>
      ) : null}

      <footer className="border-t border-border p-5 sm:px-6">
        <a href={`/q/${token}/pdf`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <Download aria-hidden /> Download PDF
        </a>
      </footer>
    </article>
  );
}
