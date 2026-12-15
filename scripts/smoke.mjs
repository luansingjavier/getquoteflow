// End-to-end HTTP smoke test against a running local stack.
//
//   npx supabase start      (local database, auth, mail catcher)
//   npm run dev             (or: npm run build && npm start)
//   npm run smoke
//
// Walks the core workflow over real HTTP: sign up -> confirm email ->
// onboarding guard -> workspace -> customer -> quote -> send -> public page ->
// PDF -> accept -> scheduled job. Refuses to run against a non-local Supabase.
import { createHash, createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const APP = (process.env.SMOKE_APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const MAIL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPABASE)) {
  console.error(`Refusing to run: NEXT_PUBLIC_SUPABASE_URL (${SUPABASE || "unset"}) is not local.`);
  process.exit(2);
}

const password = "correct-horse-battery-staple";
const email = `smoke-${Date.now()}@test.quoteflow.local`;
const supabase = createClient(SUPABASE, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const admin = createClient(SUPABASE, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

let failures = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? `  -> ${detail}` : ""}`);
  if (!ok) failures += 1;
};
const get = (path, cookie, headers = {}) =>
  fetch(`${APP}${path}`, { redirect: "manual", headers: { ...(cookie ? { cookie } : {}), ...headers } });
// Streamed pages send redirects/not-found in the body; read all of it.
const page = async (path, cookie) => {
  const r = await get(path, cookie);
  return { status: r.status, location: r.headers.get("location") ?? "", body: await r.text() };
};

// --- Auth -------------------------------------------------------------------
let r = await get("/dashboard");
check(r.status === 307 && r.headers.get("location")?.includes("/login"), "signed-out /dashboard redirects to /login", `${r.status}`);
r = await get("/quotes/00000000-0000-4000-8000-000000000000/pdf");
check([307, 401].includes(r.status), "signed-out PDF download is refused", `${r.status}`);

const signUp = await supabase.auth.signUp({ email, password, options: { data: { full_name: "Smoke Test" } } });
check(!signUp.error && !signUp.data.session, "sign-up needs email confirmation (no session yet)", signUp.error?.message);
const early = await supabase.auth.signInWithPassword({ email, password });
check(early.error?.code === "email_not_confirmed", "sign-in is refused before confirmation", early.error?.code);

let link = null;
for (let i = 0; i < 30 && !link; i++) {
  await new Promise((res) => setTimeout(res, 300));
  const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
  const id = list.messages?.[0]?.ID;
  if (!id) continue;
  const message = await (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
  link = (message.HTML ?? "").match(/href="([^"]*\/auth\/confirm[^"]*)"/)?.[1]?.replaceAll("&amp;", "&") ?? null;
}
check(Boolean(link), "confirmation email arrives with an /auth/confirm link");
if (!link) process.exit(1);
const confirmPath = new URL(link).pathname + new URL(link).search;

r = await get(confirmPath);
const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
check(r.status === 307 && r.headers.get("location")?.endsWith("/onboarding") && cookie.includes("auth-token"), "confirmation link signs in and goes to onboarding", `${r.status} ${r.headers.get("location")}`);
r = await get(confirmPath);
check(r.headers.get("location")?.includes("/login?error=link"), "a used confirmation link is rejected");
r = await get("/auth/confirm?token_hash=x&type=email&next=https://evil.example");
check(!r.headers.get("location")?.includes("evil.example"), "open redirect through next= is refused");

let p = await page("/onboarding", cookie);
check(p.status === 200 && p.body.includes("Set up your business"), "onboarding renders for a new user", `${p.status}`);
p = await page("/dashboard", cookie);
check(p.body.includes("/onboarding"), "dashboard sends a user with no workspace to onboarding");

// --- Workspace + data (as the user, through the Data API) --------------------
const session = await supabase.auth.signInWithPassword({ email, password });
check(!session.error, "sign-in works after confirmation", session.error?.message);
const org = await supabase.rpc("create_organization", { p_name: "Smoke Roofing", p_email: "office@smoke.test", p_default_tax_rate: 8.25 });
check(!org.error, "workspace is created", org.error?.message);
const customer = await supabase.from("customers").insert({ organization_id: org.data, name: "Casey Customer", email: "casey@example.com", notes: "INTERNAL-CUSTOMER-NOTE" }).select("id").single();
const quote = await supabase.rpc("save_quotation", {
  p_organization_id: org.data, p_quotation_id: null,
  p_quote: { customer_id: customer.data.id, title: "Smoke test job", internal_notes: "INTERNAL-QUOTE-NOTE", notes: "Thanks!" },
  p_items: [{ description: "Shingles", quantity: "10", unit: "sq", unit_price: "120.00", tax_rate: "8.25" }],
});
check(!quote.error, "draft quote is saved", quote.error?.message);
const quoteId = quote.data;

// --- Signed-in pages ----------------------------------------------------------
for (const [path, text] of [
  ["/dashboard", "Dashboard"],
  ["/customers", "Casey Customer"],
  [`/customers/${customer.data.id}`, "Quotation history"],
  ["/customers/new", "New customer"],
  ["/quotes", "Smoke test job"],
  ["/quotes/new", "Line items"],
  [`/quotes/${quoteId}`, "Q-0001"],
  [`/quotes/${quoteId}/edit`, "Edit Q-0001"],
  ["/settings", "Settings"],
]) {
  p = await page(path, cookie);
  check(p.status === 200 && p.body.includes(text), `page ${path} renders`, `${p.status}, missing "${text}"`);
}
p = await page("/quotes/00000000-0000-4000-8000-000000000000", cookie);
check(!p.body.includes("Line items"), "unknown quote id shows not found");
r = await get(`/quotes/${quoteId}/pdf`, cookie);
let pdf = Buffer.from(await r.arrayBuffer());
check(r.status === 200 && r.headers.get("content-type") === "application/pdf" && pdf.subarray(0, 5).toString() === "%PDF-", "member PDF download works", `${r.status} ${r.headers.get("content-type")}`);

// --- Public quote ---------------------------------------------------------------
const token = createHmac("sha256", process.env.QUOTE_TOKEN_SECRET).update(`quote-link:v1:${quoteId}`).digest("base64url");
const tokenHash = createHash("sha256").update(token).digest("hex");

p = await page(`/q/${token}`);
check(p.body.includes("not available"), "a draft is not reachable by its link");
const sent = await supabase.rpc("send_quotation", { p_quotation_id: quoteId, p_token_hash: tokenHash, p_send_email: false });
check(!sent.error, "quote is sent", sent.error?.message);

p = await page(`/q/${token}`);
check(p.status === 200 && p.body.includes("Q-0001") && p.body.includes("Smoke Roofing") && p.body.includes("Respond to this quote"), "public quote page renders without signing in", `${p.status}`);
check(p.body.includes("1,299.00"), "public page shows the server-computed total ($1,200 + 8.25% tax)");
check(!p.body.includes("INTERNAL-"), "public page contains no internal notes");
check(!p.body.includes(org.data) && !p.body.includes(customer.data.id), "public page contains no internal ids");
let status = (await supabase.from("quotations").select("status").eq("id", quoteId).single()).data.status;
check(status === "viewed", "opening the link marks the quote as viewed", status);

r = await get(`/q/${token}/pdf`);
pdf = Buffer.from(await r.arrayBuffer());
check(r.status === 200 && pdf.subarray(0, 5).toString() === "%PDF-", "customer PDF download works", `${r.status}`);
for (const bad of [quoteId, tokenHash, "x".repeat(43), "..%2F..%2Fetc"]) {
  p = await page(`/q/${bad}`);
  check(p.body.includes("not available") && !p.body.includes("Q-0001"), `invalid link "${bad.slice(0, 12)}…" shows nothing`);
}
r = await get(`/q/${"x".repeat(43)}/pdf`);
check(r.status === 404, "PDF for an invalid link is 404", `${r.status}`);

const accepted = await admin.rpc("respond_to_quote", { p_token_hash: tokenHash, p_action: "accepted", p_name: "Casey Customer" });
check(accepted.data === "accepted", "customer acceptance is recorded", accepted.data);
p = await page(`/q/${token}`);
check(p.body.includes("This quote has been accepted") && !p.body.includes("Respond to this quote"), "accepted quote shows its outcome and no response form");

// --- Scheduled job ----------------------------------------------------------------
r = await get("/api/cron/follow-ups");
check(r.status === 401, "cron endpoint refuses a request without the secret", `${r.status}`);
r = await get("/api/cron/follow-ups", null, { authorization: "Bearer wrong" });
check(r.status === 401, "cron endpoint refuses a wrong secret", `${r.status}`);
r = await get("/api/cron/follow-ups", null, { authorization: `Bearer ${process.env.CRON_SECRET}` });
const cron = await r.json().catch(() => ({}));
check(r.status === 200 && cron.ok === true, "cron endpoint runs with the secret", JSON.stringify(cron));

// --- Billing boundary + headers -----------------------------------------------------
r = await fetch(`${APP}/api/webhooks/stripe`, { method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=00" } });
if (process.env.STRIPE_WEBHOOK_SECRET) check(r.status === 401, "billing webhook rejects a bad signature", `${r.status}`);
else check(r.status === 503, "billing webhook is disabled while billing is not configured", `${r.status}`);
p = await page("/settings", cookie);
if (!process.env.STRIPE_SECRET_KEY) check(p.body.includes("Early access") && p.body.includes("Paid plans are not available yet"), "settings shows early access, with no paid state claimed");
r = await get(`/q/${token}`);
check(r.headers.get("x-robots-tag")?.includes("noindex") && r.headers.get("referrer-policy") === "no-referrer" && r.headers.get("x-frame-options") === "DENY", "public quote page sends privacy and security headers", JSON.stringify([...r.headers].filter(([k]) => /robots|referrer|frame/.test(k))));

// --- Cleanup ---------------------------------------------------------------------
await admin.from("organizations").delete().eq("id", org.data);
await admin.auth.admin.deleteUser(session.data.user.id);

console.log(failures === 0 ? "\nAll smoke checks passed." : `\n${failures} smoke check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
