"use client";

import Link, { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "./nav";

export function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {NAV_ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active
                ? "bg-sidebar-accent text-primary"
                : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
            )}
          >
            <item.icon className="size-4" aria-hidden />
            {item.label}
            <PendingHint />
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Pages load their data before they appear (no placeholder flash), so a slow
 * navigation needs some feedback: a small spinner on the clicked link, shown
 * only if it takes longer than a moment.
 */
function PendingHint() {
  const { pending } = useLinkStatus();
  return pending ? (
    <Loader2 aria-hidden className="ml-auto size-3.5 animate-spin opacity-0 [animation:spin_1s_linear_infinite,qf-fade-in_0s_linear_250ms_forwards]" />
  ) : null;
}

/** Static placeholder with identical layout, used as the Suspense fallback. */
export function NavLinksFallback() {
  return (
    <div className="flex flex-col gap-0.5" aria-hidden>
      {NAV_ITEMS.map((item) => (
        <span key={item.href} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground">
          <item.icon className="size-4" />
          {item.label}
        </span>
      ))}
    </div>
  );
}
