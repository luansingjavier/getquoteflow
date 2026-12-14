// Creates a demo workspace with sample data in the LOCAL Supabase stack.
//   npm run seed:demo
// Sign in with the email and password printed at the end. Refuses non-local databases.
import { createHash, createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPABASE)) {
  console.error("Refusing to seed: NEXT_PUBLIC_SUPABASE_URL is not local.");
  process.exit(2);
}
const APP = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const email = "demo@quoteflow.local";
const password = "demo-password-123";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(SUPABASE, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const user = createClient(SUPABASE, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, opts);
const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

// Start clean: remove a previous demo user and their workspace.
const existing = must(await admin.from("profiles").select("id").eq("email", email)).at(0);
if (existing) {
  const orgs = must(await admin.from("memberships").select("organization_id").eq("user_id", existing.id));
  if (orgs.length) must(await admin.from("organizations").delete().in("id", orgs.map((o) => o.organization_id)));
  must(await admin.auth.admin.deleteUser(existing.id));
}
must(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Dana Demo" } }));
must(await user.auth.signInWithPassword({ email, password }));

const org = must(await user.rpc("create_organization", {
  p_name: "Summit Roofing & Exteriors", p_email: "office@summitroofing.example", p_phone: "(512) 555-0142",
  p_address_line1: "410 Congress Ave", p_city: "Austin", p_region: "TX", p_postal_code: "78701", p_default_tax_rate: 8.25,
}));
must(await user.from("organizations").update({ default_terms: "50% deposit on acceptance. Balance due on completion. Workmanship guaranteed for 2 years." }).eq("id", org));

const customers = {};
for (const c of [
  { name: "Maria Alvarez", email: "maria@example.com", phone: "(512) 555-0111", city: "Austin", region: "TX" },
  { name: "James O'Connor", company: "O'Connor Property Group", email: "james@example.com", city: "Round Rock", region: "TX" },
  { name: "Priya Shah", email: "priya@example.com", city: "Cedar Park", region: "TX" },
  { name: "Tom Becker", company: "Becker Dental", phone: "(512) 555-0188", city: "Austin", region: "TX" },
]) {
  customers[c.name] = must(await user.from("customers").insert({ organization_id: org, ...c }).select("id").single()).id;
}

const quotes = [
  ["Maria Alvarez", "Full roof replacement", "accepted", [["Tear-off and disposal", 24, "sq", 85], ["Architectural shingles, installed", 24, "sq", 310], ["Ridge vent", 40, "ft", 9.5]]],
  ["James O'Connor", "Gutter replacement, 3 units", "viewed", [["Seamless 6\" gutters", 320, "ft", 11.25], ["Downspouts", 12, "ea", 95]]],
  ["Priya Shah", "Storm damage repair", "sent", [["Replace damaged shingles", 3, "sq", 340], ["Flashing repair", 1, "job", 450]]],
  ["Tom Becker", "Flat roof coating", "rejected", [["Silicone roof coating", 1800, "sq ft", 2.4]]],
  ["Maria Alvarez", "Skylight installation", "draft", [["Skylight, supplied and fitted", 2, "ea", 1250]]],
  ["Priya Shah", "Annual roof inspection", "accepted", [["Inspection and report", 1, "job", 275]]],
];
const links = [];
for (const [customer, title, outcome, items] of quotes) {
  const id = must(await user.rpc("save_quotation", {
    p_organization_id: org, p_quotation_id: null,
    p_quote: { customer_id: customers[customer], title, notes: "Thank you for the opportunity to quote.", internal_notes: "Demo data." },
    p_items: items.map(([description, quantity, unit, unit_price]) => ({ description, quantity: String(quantity), unit, unit_price: String(unit_price), tax_rate: "8.25" })),
  }));
  if (outcome === "draft") continue;
  const token = createHmac("sha256", process.env.QUOTE_TOKEN_SECRET).update(`quote-link:v1:${id}`).digest("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  must(await user.rpc("send_quotation", { p_quotation_id: id, p_token_hash: hash, p_send_email: false }));
  if (outcome === "viewed") must(await admin.rpc("record_quote_view", { p_token_hash: hash }));
  if (outcome === "accepted" || outcome === "rejected") must(await admin.rpc("respond_to_quote", { p_token_hash: hash, p_action: outcome, p_name: customer }));
  if (outcome === "sent" || outcome === "viewed") links.push(`${title}: ${APP}/q/${token}`);
}

console.log(`Demo workspace ready.\n  Sign in at ${APP}/login\n  Email:    ${email}\n  Password: ${password}\n\nOpen customer links:\n  ${links.join("\n  ")}`);
