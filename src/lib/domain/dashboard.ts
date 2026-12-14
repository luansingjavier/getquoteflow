import { percentOf, sumMoney } from "@/lib/domain/money";
import { QUOTE_STATUSES, type QuoteStatus } from "@/lib/domain/quote-status";

/**
 * Turns the raw aggregates from public.dashboard_metrics() into the numbers
 * shown on the dashboard. Pure and decimal-safe (amounts stay strings).
 */

export type RawDashboardMetrics = {
  currency: string;
  by_status: { status: QuoteStatus; count: number; total: string }[];
  monthly: { month: string; quoted: string; accepted: string }[];
  other_currency_count: number;
};

export type DashboardSummary = {
  currency: string;
  counts: Record<QuoteStatus, number>;
  totalQuotes: number;
  /** Everything that reached a customer: sent, viewed, accepted, rejected, expired. */
  quotedValue: string;
  /** Awaiting a response: sent + viewed. */
  pendingValue: string;
  acceptedValue: string;
  /** Quotes with a final outcome: accepted + rejected + expired. */
  decidedCount: number;
  /** accepted / decided, as a percentage with one decimal; null with no outcomes yet. */
  conversionRate: string | null;
  monthly: { month: string; quoted: string; accepted: string }[];
  otherCurrencyCount: number;
};

export function summarizeDashboard(raw: RawDashboardMetrics): DashboardSummary {
  const counts = Object.fromEntries(QUOTE_STATUSES.map((s) => [s, 0])) as Record<QuoteStatus, number>;
  const totals = Object.fromEntries(QUOTE_STATUSES.map((s) => [s, "0"])) as Record<QuoteStatus, string>;
  for (const row of raw.by_status) {
    if (row.status in counts) {
      counts[row.status] = Number(row.count);
      totals[row.status] = row.total;
    }
  }
  const decidedCount = counts.accepted + counts.rejected + counts.expired;

  return {
    currency: raw.currency,
    counts,
    totalQuotes: QUOTE_STATUSES.reduce((n, s) => n + counts[s], 0),
    quotedValue: sumMoney([totals.sent, totals.viewed, totals.accepted, totals.rejected, totals.expired]),
    pendingValue: sumMoney([totals.sent, totals.viewed]),
    acceptedValue: sumMoney([totals.accepted]),
    decidedCount,
    conversionRate: decidedCount === 0 ? null : percentOf(counts.accepted, decidedCount),
    monthly: raw.monthly,
    otherCurrencyCount: Number(raw.other_currency_count),
  };
}

export const DASHBOARD_PERIODS = [
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "90d", label: "Last 90 days", days: 90 },
  { id: "12m", label: "Last 12 months", days: 365 },
  { id: "all", label: "All time", days: null },
] as const;

export type DashboardPeriodId = (typeof DASHBOARD_PERIODS)[number]["id"];

export function resolvePeriod(id: unknown) {
  return DASHBOARD_PERIODS.find((p) => p.id === id) ?? DASHBOARD_PERIODS[3];
}
