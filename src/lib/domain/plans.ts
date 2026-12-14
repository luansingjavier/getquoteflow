/**
 * Plan catalogue and entitlements. Prices are provisional test prices from the
 * build plan and must be validated with customers before launch.
 * Pure module: safe to import from client and server code.
 */

export const PLAN_IDS = ["starter", "professional", "business"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export type Plan = {
  id: PlanId;
  name: string;
  priceUsd: number;
  /** Maximum active members in the organization. */
  maxUsers: number;
  /** Maximum quotes created per calendar month; null means unlimited. */
  maxQuotesPerMonth: number | null;
  followUpReminders: boolean;
  highlights: string[];
};

export const PLANS: readonly Plan[] = [
  {
    id: "starter",
    name: "Starter",
    priceUsd: 19,
    maxUsers: 1,
    maxQuotesPerMonth: 20,
    followUpReminders: false,
    highlights: [
      "1 user",
      "Up to 20 quotes per month",
      "Customers, quotes, PDF and share links",
    ],
  },
  {
    id: "professional",
    name: "Professional",
    priceUsd: 49,
    maxUsers: 3,
    maxQuotesPerMonth: null,
    followUpReminders: true,
    highlights: [
      "Up to 3 users",
      "Unlimited quotes",
      "Automatic follow-up reminders",
    ],
  },
  {
    id: "business",
    name: "Business",
    priceUsd: 99,
    maxUsers: 10,
    maxQuotesPerMonth: null,
    followUpReminders: true,
    highlights: [
      "Up to 10 users",
      "Unlimited quotes",
      "Team features and expanded reporting",
    ],
  },
];

export function getPlan(id: PlanId): Plan {
  const plan = PLANS.find((p) => p.id === id);
  if (!plan) throw new Error(`Unknown plan: ${id}`);
  return plan;
}

export function isPlanId(value: unknown): value is PlanId {
  return (
    typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value)
  );
}
