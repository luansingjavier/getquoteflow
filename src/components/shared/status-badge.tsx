import { cn } from "@/lib/utils";
import {
  QUOTE_STATUS_LABELS,
  type QuoteStatus,
} from "@/lib/domain/quote-status";

const STYLES: Record<QuoteStatus, string> = {
  draft: "bg-muted text-muted-foreground border-border",
  sent: "bg-blue-50 text-blue-700 border-blue-200",
  viewed: "bg-indigo-50 text-indigo-700 border-indigo-200",
  accepted: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
  expired: "bg-amber-50 text-amber-800 border-amber-200",
};

export function StatusBadge({
  status,
  className,
}: {
  status: QuoteStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap",
        STYLES[status],
        className,
      )}
    >
      {QUOTE_STATUS_LABELS[status]}
    </span>
  );
}
