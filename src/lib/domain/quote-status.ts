/**
 * Quotation status model and the allowed state transitions.
 * Pure module: safe to import from client and server code.
 */

export const QUOTE_STATUSES = [
  "draft",
  "sent",
  "viewed",
  "accepted",
  "rejected",
  "expired",
] as const;

export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  viewed: "Viewed",
  accepted: "Accepted",
  rejected: "Rejected",
  expired: "Expired",
};

/** Statuses after which a quote can no longer change. */
export const TERMINAL_STATUSES: readonly QuoteStatus[] = [
  "accepted",
  "rejected",
  "expired",
];

/** Statuses in which the customer may still respond. */
export const OPEN_STATUSES: readonly QuoteStatus[] = ["sent", "viewed"];

const TRANSITIONS: Record<QuoteStatus, readonly QuoteStatus[]> = {
  draft: ["sent"],
  sent: ["viewed", "accepted", "rejected", "expired"],
  viewed: ["accepted", "rejected", "expired"],
  accepted: [],
  rejected: [],
  expired: [],
};

export function isQuoteStatus(value: unknown): value is QuoteStatus {
  return (
    typeof value === "string" &&
    (QUOTE_STATUSES as readonly string[]).includes(value)
  );
}

export function canTransition(from: QuoteStatus, to: QuoteStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(status: QuoteStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export function isOpenForResponse(status: QuoteStatus): boolean {
  return OPEN_STATUSES.includes(status);
}

/** Only drafts may be edited or deleted; sent quotes are an auditable record. */
export function isEditable(status: QuoteStatus): boolean {
  return status === "draft";
}

/**
 * A quote is past its expiry when today's date (YYYY-MM-DD, in the
 * organization's reference timezone) is strictly after the expiry date.
 * The quote remains valid through the whole of its expiry date.
 */
export function isPastExpiry(
  expiryDate: string | null,
  today: string,
): boolean {
  if (!expiryDate) return false;
  return today > expiryDate;
}
