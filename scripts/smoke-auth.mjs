// Local smoke test for the auth email round trip. Requires `npx supabase start`
// and `npm run dev`. Signs up, reads the confirmation email from the local
// mail catcher, follows the link through /auth/confirm and checks that the
// session cookie opens a protected page.
import { createClient } from "@supabase/supabase-js";

const APP = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const MAIL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

const email = `smoke-${Date.now()}@test.quoteflow.local`;
const supabase = createClient(SUPABASE, KEY, { auth: { persistSession: false } });

const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) process.exitCode = 1;
};

let r = await fetch(`${APP}/dashboard`, { redirect: "manual" });
check(r.status === 307 && r.headers.get("location")?.includes("/login"), "signed-out /dashboard redirects to /login", `${r.status} ${r.headers.get("location")}`);

const { data, error } = await supabase.auth.signUp({ email, password: "correct-horse-battery", options: { data: { full_name: "Smoke Test" } } });
check(!error && !data.session, "sign-up succeeds without a session (email confirmation required)", error?.message);

const signIn = await supabase.auth.signInWithPassword({ email, password: "correct-horse-battery" });
check(signIn.error?.code === "email_not_confirmed", "sign-in is refused before confirmation", signIn.error?.code);

let link = null;
for (let i = 0; i < 20 && !link; i++) {
  await new Promise((res) => setTimeout(res, 300));
  const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
  const id = list.messages?.[0]?.ID;
  if (!id) continue;
  const message = await (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
  link = (message.HTML ?? "").match(/href="([^"]*\/auth\/confirm[^"]*)"/)?.[1]?.replaceAll("&amp;", "&") ?? null;
}
check(Boolean(link), "confirmation email arrives with an /auth/confirm link", link ?? "no email");
if (!link) process.exit(1);

r = await fetch(link.replace("http://localhost:3000", APP), { redirect: "manual" });
const cookies = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
check(r.status === 307 && r.headers.get("location")?.endsWith("/onboarding") && cookies.includes("auth-token"), "confirm link signs in and redirects to onboarding", `${r.status} ${r.headers.get("location")}`);

r = await fetch(`${APP}/onboarding`, { headers: { cookie: cookies }, redirect: "manual" });
const body = await r.text();
check(r.status === 200 && body.includes("Set up your business"), "onboarding renders for the new user", String(r.status));

r = await fetch(`${APP}/dashboard`, { headers: { cookie: cookies }, redirect: "manual" });
const dash = await r.text();
check(dash.includes("/onboarding"), "dashboard sends a user without a workspace to onboarding", String(r.status));

r = await fetch(link.replace("http://localhost:3000", APP), { redirect: "manual" });
check(r.headers.get("location")?.includes("/login?error=link"), "a used confirmation link is rejected", r.headers.get("location") ?? "");

r = await fetch(`${APP}/auth/confirm?token_hash=x&type=email&next=https://evil.example`, { redirect: "manual" });
check(!r.headers.get("location")?.includes("evil.example"), "open redirect via next= is refused", r.headers.get("location") ?? "");
