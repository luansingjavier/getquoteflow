/**
 * Helpers for API-level integration tests. Unlike tests/db (raw SQL), these
 * go through the real Supabase Data API with real user sessions, and call the
 * application's service modules exactly as Server Actions do.
 */
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { OrgContext } from "@/lib/auth/session";
import type { Database } from "@/lib/database.types";
import type { EmailTransport, OutgoingEmail } from "@/lib/email/transport";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!url || !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
  throw new Error(`Refusing to run API tests against non-local Supabase URL "${url}"`);
}

export const admin = createClient<Database>(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const users: string[] = [];
const orgs: string[] = [];

export type TestTenant = {
  ctx: OrgContext;
  client: SupabaseClient<Database>;
  userId: string;
  email: string;
  orgId: string;
};

/** A confirmed user, signed in, with their own organization. */
export async function createTenant(name: string): Promise<TestTenant> {
  const email = `${name.toLowerCase().replace(/\W+/g, "-")}-${randomUUID().slice(0, 8)}@test.quoteflow.local`;
  const password = `pw-${randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (created.error) throw created.error;
  const userId = created.data.user.id;
  users.push(userId);

  const client = createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;

  const org = await client.rpc("create_organization", { p_name: name, p_email: `office@${name.toLowerCase().replace(/\W+/g, "")}.test` });
  if (org.error) throw org.error;
  orgs.push(org.data);

  const { data: organization, error } = await client.from("organizations").select("*").eq("id", org.data).single();
  if (error) throw error;

  return {
    client,
    userId,
    email,
    orgId: org.data,
    ctx: {
      // Same client type the app uses, bound to this user's session.
      supabase: client as unknown as OrgContext["supabase"],
      user: { id: userId, email },
      organization,
      role: "owner",
    },
  };
}

/** A confirmed, signed-in user with no organization yet. */
export async function createLooseUser(name: string) {
  const email = `${name.toLowerCase().replace(/\W+/g, "-")}-${randomUUID().slice(0, 8)}@test.quoteflow.local`;
  const password = `pw-${randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (created.error) throw created.error;
  users.push(created.data.user.id);
  const client = createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { client, userId: created.data.user.id, email };
}

/** The context the app would build for `user` acting inside `tenant`'s organization. */
export async function contextFor(
  user: { client: SupabaseClient<Database>; userId: string; email: string },
  tenant: TestTenant,
  role: OrgContext["role"],
): Promise<OrgContext> {
  const { data } = await admin.from("organizations").select("*").eq("id", tenant.orgId).single();
  return {
    supabase: user.client as unknown as OrgContext["supabase"],
    user: { id: user.userId, email: user.email },
    organization: data!,
    role,
  };
}

/** An unauthenticated Data API client (publishable key only). */
export function anonClient(): SupabaseClient<Database> {
  return createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function cleanupTenants(): Promise<void> {
  if (orgs.length) await admin.from("organizations").delete().in("id", orgs);
  for (const id of users) await admin.auth.admin.deleteUser(id);
  orgs.length = 0;
  users.length = 0;
}

/** Records emails instead of sending them; can be told to fail. */
export function fakeTransport(options: { failTimes?: number } = {}) {
  const sent: OutgoingEmail[] = [];
  const attempts: OutgoingEmail[] = [];
  let failures = options.failTimes ?? 0;
  const transport: EmailTransport = {
    async send(email) {
      attempts.push(email);
      if (failures > 0) {
        failures -= 1;
        throw new Error("simulated provider outage");
      }
      // Honour the idempotency key like the real provider does.
      if (!sent.some((s) => s.idempotencyKey === email.idempotencyKey)) sent.push(email);
      return { id: `msg_${sent.length}` };
    },
  };
  return { transport, sent, attempts };
}

export const validCustomer = {
  name: "Casey Customer", company: "Casey LLC", email: "casey@example.com", phone: "555-0199",
  addressLine1: "9 Oak Ave", addressLine2: "", city: "Denver", region: "CO", postalCode: "80202",
  country: "US" as const, notes: "INTERNAL-CUSTOMER-NOTE slow payer",
};

export function validQuote(customerId: string) {
  return {
    customerId, title: "Kitchen remodel", issueDate: new Date().toISOString().slice(0, 10), expiryDate: "" as const,
    notes: "Thank you", terms: "50% deposit", internalNotes: "INTERNAL-QUOTE-NOTE margin 40%",
    discountType: "percent" as const, discountValue: "10",
    items: [
      { description: "Cabinets", quantity: "4", unit: "ea", unitPrice: "250.00", discountPercent: "0", taxRate: "20" },
      { description: "Labour", quantity: "10", unit: "hr", unitPrice: "60.00", discountPercent: "0", taxRate: "0" },
    ],
  };
}
