import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase session cookie and performs an OPTIMISTIC redirect
 * for signed-out visitors. This is a convenience only: real authorization
 * happens in the data access layer (src/lib/auth/session.ts) and in Postgres
 * Row Level Security.
 */

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/customers",
  "/help",
  "/quotes",
  "/settings",
  "/onboarding",
];
const AUTH_PAGES = ["/login", "/register", "/forgot-password"];

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    // Not configured yet; pages render their own configuration error.
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [name, value] of Object.entries(headers ?? {})) {
          response.headers.set(name, value);
        }
      },
    },
  });

  // Verifies the JWT and refreshes it when needed.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  const isAuthPage = AUTH_PAGES.includes(pathname);

  if (isProtected && !signedIn) {
    return redirectKeepingCookies(request, response, "/login", pathname);
  }
  if (isAuthPage && signedIn) {
    return redirectKeepingCookies(request, response, "/dashboard");
  }
  return response;
}

function redirectKeepingCookies(
  request: NextRequest,
  from: NextResponse,
  to: string,
  next?: string,
) {
  const target = request.nextUrl.clone();
  target.pathname = to;
  target.search = "";
  if (next && next !== "/dashboard") target.searchParams.set("next", next);
  const redirect = NextResponse.redirect(target);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}

export const config = {
  matcher: [
    // Everything except static assets, the public quote page, and API routes
    // that authenticate by other means (cron secret, webhook signature).
    "/((?!_next/static|_next/image|favicon.ico|q/|api/cron|api/webhooks|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
