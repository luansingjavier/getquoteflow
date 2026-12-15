import { Suspense } from "react";
import { MobileNav } from "@/components/layout/mobile-nav";
import { NavLinks, NavLinksFallback } from "@/components/layout/nav-links";
import { UserMenu } from "@/components/layout/user-menu";
import { Logo } from "@/components/shared/logo";
import { PageSkeleton } from "@/components/shared/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { requireOrg } from "@/lib/auth/session";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 bg-muted/40">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 md:flex">
        <Logo />
        <Suspense fallback={<NavLinksFallback />}>
          <NavLinks />
        </Suspense>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-background/95 px-3 backdrop-blur md:px-6">
          <div className="flex shrink-0 items-center gap-2 md:hidden">
            <Suspense fallback={<Skeleton className="size-9" />}>
              <MobileNav />
            </Suspense>
            <Logo />
          </div>
          <div className="ml-auto flex min-w-0">
            <Suspense fallback={<Skeleton className="h-8 w-36" />}>
              <CurrentUserMenu />
            </Suspense>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-6 md:py-8">
          <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
        </main>
      </div>
    </div>
  );
}

async function CurrentUserMenu() {
  const { user, organization } = await requireOrg();
  return <UserMenu email={user.email} organizationName={organization.name} />;
}
