"use client";

import { useSyncExternalStore } from "react";
import { formatDateTime } from "@/lib/domain/locale";

const subscribe = () => () => {};

/**
 * A timestamp in the viewer's own time zone. The server (and the first paint)
 * shows UTC; after hydration it switches to local time.
 */
export function LocalDateTime({ iso, locale }: { iso: string | null | undefined; locale?: string }) {
  const text = useSyncExternalStore(
    subscribe,
    () => formatLocal(iso, locale),
    () => formatDateTime(iso, locale),
  );
  return <time dateTime={iso ?? undefined}>{text}</time>;
}

function formatLocal(iso: string | null | undefined, locale = "en-US"): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(date);
}
