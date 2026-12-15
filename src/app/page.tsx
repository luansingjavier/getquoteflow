import Link from "next/link";
import { BellRing, FileText, MousePointerClick, Send } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { buttonVariants } from "@/components/ui/button";
import { PLANS } from "@/lib/domain/plans";
import { cn } from "@/lib/utils";

const FEATURES = [
  {
    icon: FileText,
    title: "Professional estimates",
    body: "Build a quote from line items with tax and discounts calculated for you, then export a polished PDF.",
  },
  {
    icon: Send,
    title: "One link to share",
    body: "Send customers a secure link. They can review the quote on any device without creating an account.",
  },
  {
    icon: MousePointerClick,
    title: "Approvals you can see",
    body: "Know when a quote is viewed, accepted or declined, with a timestamped history for every quote.",
  },
  {
    icon: BellRing,
    title: "Follow-ups that run themselves",
    body: "Scheduled reminders nudge customers who have not responded, and stop the moment they do.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-full flex-col bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <Logo />
          <nav className="flex items-center gap-2">
            <Link
              href="/login"
              className={buttonVariants({ variant: "ghost", size: "lg" })}
            >
              Sign in
            </Link>
            <Link href="/register" className={buttonVariants({ size: "lg" })}>
              Get started
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto w-full max-w-5xl px-4 py-20 text-center sm:py-28">
          <p className="text-sm font-medium text-primary">
            Quotation software for small contractors
          </p>
          <h1 className="mx-auto mt-3 max-w-2xl text-4xl font-semibold tracking-tight text-balance text-foreground sm:text-5xl">
            Turn more quotations into paying customers
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base text-pretty text-muted-foreground">
            Create professional estimates, share them with a link, track
            approvals, and follow up on pending quotes — without a
            construction-management suite you will never finish setting up.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/register"
              className={cn(buttonVariants({ size: "lg" }), "px-5")}
            >
              Create your first quote
            </Link>
            <Link
              href="/login"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "px-5",
              )}
            >
              Sign in
            </Link>
          </div>
        </section>

        <section className="border-y border-border bg-muted/50">
          <div className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-16 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <div
                key={feature.title}
                className="rounded-xl border border-border bg-card p-5"
              >
                <feature.icon className="size-5 text-primary" aria-hidden />
                <h2 className="mt-3 text-sm font-semibold text-foreground">
                  {feature.title}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {feature.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto w-full max-w-5xl px-4 py-16">
          <h2 className="text-center text-2xl font-semibold tracking-tight text-foreground">
            Simple plans
          </h2>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            Early-access pricing. Online checkout is not open yet — create an
            account and we will be in touch.
          </p>
          <div className="mt-8 grid gap-6 sm:grid-cols-3">
            {PLANS.map((plan) => (
              <div
                key={plan.id}
                className="flex flex-col rounded-xl border border-border bg-card p-5"
              >
                <h3 className="text-sm font-semibold text-foreground">
                  {plan.name}
                </h3>
                <p className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
                  ${plan.priceUsd}
                  <span className="text-sm font-normal text-muted-foreground">
                    /month
                  </span>
                </p>
                <ul className="mt-4 space-y-1.5 text-sm text-muted-foreground">
                  {plan.highlights.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-6 text-xs text-muted-foreground">
          <span>GetQuoteFlow</span>
          <span>Built for small contracting businesses</span>
        </div>
      </footer>
    </div>
  );
}
