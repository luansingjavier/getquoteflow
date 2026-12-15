import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { isAdminRole, requireOrg } from "@/lib/auth/session";
import { formatDate, localeFor } from "@/lib/domain/locale";
import { getPlan, isPlanId, PLANS } from "@/lib/domain/plans";
import { stripeConfig } from "@/lib/env";
import { logoPublicUrl } from "@/lib/services/logo";
import { getSubscription, listMembers } from "@/lib/services/settings";
import { CheckoutButtons, ManageBillingButton } from "./billing-section";
import { LogoForm, ProfileForm, QuoteSettingsForm, TeamSection } from "./settings-forms";

export const metadata: Metadata = { title: "Settings" };

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4 border-t border-border pt-8 first:border-t-0 first:pt-0 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      <div>
        <h2 id={id} className="text-sm font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0 rounded-xl border border-border bg-card p-5">{children}</div>
    </section>
  );
}

const ACTIVE_STATUSES = ["trialing", "active", "past_due"];
const STATUS_LABEL: Record<string, string> = {
  trialing: "Trial", active: "Active", past_due: "Payment overdue", paused: "Paused", canceled: "Cancelled", unpaid: "Unpaid",
};

type SettingsProps = { searchParams: Promise<{ billing?: string | string[] }> };

export default function SettingsPage(props: SettingsProps) {
  return <SettingsContent {...props} />;
}

async function SettingsContent({ searchParams }: SettingsProps) {
  const [ctx, sp] = await Promise.all([requireOrg(), searchParams]);
  const returnedFrom = sp.billing === "success" || sp.billing === "cancelled" ? sp.billing : null;
  const org = ctx.organization;
  const canEdit = isAdminRole(ctx.role);
  const isOwner = ctx.role === "owner";
  const [members, subscription] = await Promise.all([listMembers(ctx), getSubscription(ctx)]);
  const locale = localeFor(org.country);

  // Entitlements mirror public.org_effective_plan(): a live subscription's
  // plan, otherwise early access with Professional limits.
  const subscribed = subscription !== null && ACTIVE_STATUSES.includes(subscription.status) && isPlanId(subscription.plan);
  // A lapsed subscription falls back to Starter limits.
  const plan = getPlan(subscribed && isPlanId(subscription.plan) ? subscription.plan : subscription ? "starter" : "professional");
  const stripe = stripeConfig();

  return (
    <div className="space-y-8">
      <PageHeader title="Settings" description={canEdit ? "Manage your business, quotes, team and plan." : "Only owners and admins can change these settings."} />

      <Section id="profile" title="Business profile" description="Shown on your quotes, PDFs and the page your customers see.">
        <div className="space-y-6">
          <LogoForm logoUrl={logoPublicUrl(org.logo_path)} canEdit={canEdit} />
          <ProfileForm
            canEdit={canEdit}
            defaultValues={{
              name: org.name, email: org.email, phone: org.phone,
              addressLine1: org.address_line1, addressLine2: org.address_line2, city: org.city,
              region: org.region, postalCode: org.postal_code,
              country: org.country as never, currency: org.currency as never,
              defaultTaxRate: String(org.default_tax_rate),
            }}
          />
        </div>
      </Section>

      <Section id="quote-settings" title="Quotes" description="Numbering, validity, default terms and reminders. Changing the currency or tax rate affects new quotes only.">
        <QuoteSettingsForm
          canEdit={canEdit}
          remindersAvailable={plan.followUpReminders}
          defaultValues={{
            quotePrefix: org.quote_prefix,
            nextQuoteNumber: String(org.next_quote_number),
            defaultValidityDays: String(org.default_validity_days),
            defaultTerms: org.default_terms,
            remindersEnabled: org.reminders_enabled,
            reminderDays: org.reminder_days.join(", "),
          }}
        />
      </Section>

      <Section id="team" title="Team" description="Owners manage the team. Admins can change settings. Members create customers and quotes.">
        <TeamSection members={members} currentUserId={ctx.user.id} canManage={isOwner} seatsUsed={members.length} seatLimit={plan.maxUsers} />
      </Section>

      <Section id="billing" title="Plan and billing" description="Your current plan and what it includes.">
        <div className="space-y-4">
          {subscribed ? (
            <div>
              <p className="text-sm font-medium">{plan.name} plan · {STATUS_LABEL[subscription.status] ?? subscription.status}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {subscription.current_period_end
                  ? `${subscription.cancel_at_period_end ? "Ends" : "Renews"} on ${formatDate(subscription.current_period_end.slice(0, 10), locale)}.`
                  : null}
                {subscription.status === "past_due" ? " Your last payment failed. Update your payment method to keep your plan." : null}
              </p>
            </div>
          ) : subscription ? (
            <div>
              <p className="text-sm font-medium">No active subscription</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Your {isPlanId(subscription.plan) ? getPlan(subscription.plan).name : ""} subscription is {(STATUS_LABEL[subscription.status] ?? subscription.status).toLowerCase()}. You are not being charged. Until you subscribe again, the workspace has Starter limits.
              </p>
            </div>
          ) : (
            <div>
              <p className="text-sm font-medium">Early access · no subscription</p>
              <p className="mt-1 text-sm text-muted-foreground">
                You are not being charged. Early access includes up to {plan.maxUsers} users, unlimited quotes and automatic reminders.
              </p>
            </div>
          )}
          <ul className="list-inside list-disc text-sm text-muted-foreground">
            {plan.highlights.map((h) => <li key={h}>{h}</li>)}
          </ul>

          {/* Coming back from Checkout proves nothing: the plan above changes only when Stripe's webhook arrives. */}
          {stripe && returnedFrom === "success" && !subscribed ? (
            <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
              Thanks. Your plan will show here once Stripe confirms the payment, usually within a minute. Reload this page to check.
            </p>
          ) : stripe && returnedFrom === "cancelled" && !subscribed ? (
            <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">Checkout was cancelled. You have not been charged.</p>
          ) : null}

          {!stripe ? (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              Paid plans are not available yet. Online billing has not been switched on for this site.
            </p>
          ) : !isOwner ? (
            <p className="text-sm text-muted-foreground">Only an owner can manage billing.</p>
          ) : subscribed && subscription.provider_customer_id ? (
            <ManageBillingButton />
          ) : (
            <CheckoutButtons plans={PLANS.map((p) => ({ id: p.id, name: p.name, price: p.priceUsd }))} testMode={stripe.mode === "test"} />
          )}
        </div>
      </Section>
    </div>
  );
}
