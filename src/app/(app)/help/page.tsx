import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = { title: "Help" };

const STEPS: { title: string; body: string; href?: string; link?: string }[] = [
  {
    title: "Add a customer",
    body: "Go to Customers and choose New customer. Only the name is required; add an email if you want GetQuoteFlow to email quotes and reminders for you.",
    href: "/customers/new",
    link: "Add a customer",
  },
  {
    title: "Build a quote",
    body: "Choose New quote, pick the customer, and add a line for each part of the job with a quantity and price. The total, including tax and any discount, updates as you type. Save it as a draft.",
    href: "/quotes/new",
    link: "Create a quote",
  },
  {
    title: "Send it",
    body: "Open the draft and choose Send. This creates a private link for your customer and locks the quote so it cannot change after they see it. Copy the link and share it by text or email, or let GetQuoteFlow email it with the PDF attached when email is set up.",
  },
  {
    title: "Your customer responds",
    body: "They open the link on any device, with no account, and can download the PDF, then accept or decline. Their name and the time are recorded. If they tell you by phone instead, use Mark accepted or Mark rejected on the quote.",
  },
  {
    title: "Track what is outstanding",
    body: "The Quotes list shows every quote and its status: Draft, Sent, Viewed, Accepted, Rejected or Expired. The dashboard adds up quoted, pending and accepted value and your conversion rate.",
    href: "/quotes",
    link: "View quotes",
  },
  {
    title: "Set up your business",
    body: "In Settings, add your logo and contact details, choose your currency and tax rate, set quote numbering and default terms, turn on automatic reminders, and add teammates.",
    href: "/settings",
    link: "Open settings",
  },
];

// Static page: nothing here depends on the signed-in user (the layout checks access).
export default function HelpPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Help" description="A two-minute tour of GetQuoteFlow, from first customer to accepted quote." />

      <section aria-labelledby="video" className="overflow-hidden rounded-xl border border-border bg-card">
        <h2 id="video" className="border-b border-border px-5 py-3 text-sm font-semibold">Video tutorial</h2>
        <div className="bg-slate-950">
          <video
            controls
            preload="metadata"
            playsInline
            poster="/tutorial/poster.jpg"
            aria-describedby="video-note"
            className="mx-auto aspect-video w-full max-w-4xl"
          >
            <source src="/tutorial/quoteflow-tutorial.mp4" type="video/mp4" />
            Your browser cannot play this video. The steps are written out below.
          </video>
        </div>
        <p id="video-note" className="px-5 py-3 text-xs text-muted-foreground">
          About 2 minutes, no sound. Each step is captioned on screen and written out below. It uses sample data.
        </p>
      </section>

      <section aria-labelledby="steps" className="rounded-xl border border-border bg-card p-5">
        <h2 id="steps" className="mb-4 text-sm font-semibold">Step by step</h2>
        <ol className="space-y-5">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                {i + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-medium">{step.title}</h3>
                <p className="mt-1 max-w-prose text-sm text-muted-foreground">{step.body}</p>
                {step.href ? (
                  <Link href={step.href} className="mt-1.5 inline-block text-sm font-medium text-primary hover:underline">
                    {step.link} →
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
