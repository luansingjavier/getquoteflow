/**
 * Helpers for database integration tests. They run against the LOCAL Supabase
 * Postgres (see README "Testing") and impersonate real roles the same way the
 * Data API does: `set local role` + `request.jwt.claims`.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";

const DEFAULT_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const url = process.env.TEST_DATABASE_URL ?? DEFAULT_URL;

// Safety: these tests create and delete rows. Refuse anything that is not local.
const host = new URL(url).hostname;
if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
  throw new Error(`Refusing to run database tests against non-local host "${host}"`);
}

// Return numeric/date columns as strings (no float conversion).
pg.types.setTypeParser(1700, (v) => v);
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: url, max: 8 });

export type Q = <R extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params?: unknown[],
) => Promise<pg.QueryResult<R>>;

async function withRole<T>(
  role: "authenticated" | "anon" | "service_role",
  claims: Record<string, unknown>,
  fn: (q: Q) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`set local role ${role}`);
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role, ...claims }),
    ]);
    const result = await fn((sql, params) => client.query(sql, params));
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Run as a signed-in user (role `authenticated`, auth.uid() = userId). */
export function asUser<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  return withRole("authenticated", { sub: userId }, fn);
}

/** Run as an unauthenticated Data API caller. */
export function asAnon<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  return withRole("anon", {}, fn);
}

/** Run as the server-side service role (bypasses RLS). */
export function asService<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  return withRole("service_role", {}, fn);
}

/** Superuser query for fixtures and assertions. */
export const admin: Q = (sql, params) => pool.query(sql, params);

const createdUsers: string[] = [];
const createdOrgs: string[] = [];

export async function createUser(label = "user"): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `${label}-${id.slice(0, 8)}@test.quoteflow.local`;
  await admin(
    `insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                             email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                             created_at, updated_at)
     values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
             $2, '', now(), '{}'::jsonb, $3::jsonb, now(), now())`,
    [id, email, JSON.stringify({ full_name: `Test ${label}` })],
  );
  createdUsers.push(id);
  return { id, email };
}

export async function createOrg(ownerId: string, name: string): Promise<string> {
  const orgId = await asUser(ownerId, async (q) => {
    const r = await q<{ id: string }>(
      "select public.create_organization(p_name => $1, p_email => $2) as id",
      [name, "office@example.com"],
    );
    return r.rows[0].id;
  });
  createdOrgs.push(orgId);
  return orgId;
}

export async function createCustomer(
  userId: string,
  orgId: string,
  overrides: { name?: string; email?: string; notes?: string } = {},
): Promise<string> {
  return asUser(userId, async (q) => {
    const r = await q<{ id: string }>(
      `insert into public.customers (organization_id, name, email, notes)
       values ($1, $2, $3, $4) returning id`,
      [
        orgId,
        overrides.name ?? "Casey Customer",
        overrides.email ?? "casey@example.com",
        overrides.notes ?? "",
      ],
    );
    return r.rows[0].id;
  });
}

export type ItemSeed = {
  description?: string;
  quantity: string | number;
  unitPrice: string | number;
  discountPercent?: string | number;
  taxRate?: string | number;
};

export async function createQuote(
  userId: string,
  orgId: string,
  customerId: string,
  items: ItemSeed[] = [{ quantity: 1, unitPrice: "100.00" }],
  quote: { discountType?: string; discountValue?: string; expiryDate?: string | null } = {},
): Promise<string> {
  return asUser(userId, async (q) => {
    const r = await q<{ id: string }>(
      `insert into public.quotations (organization_id, customer_id, title, discount_type, discount_value, expiry_date)
       values ($1, $2, 'Test quote', $3, $4, $5) returning id`,
      [orgId, customerId, quote.discountType ?? "none", quote.discountValue ?? "0", quote.expiryDate ?? null],
    );
    const id = r.rows[0].id;
    let position = 0;
    for (const item of items) {
      await q(
        `insert into public.quotation_items
           (organization_id, quotation_id, position, description, quantity, unit_price, discount_percent, tax_rate)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          orgId, id, position++, item.description ?? "Labour",
          item.quantity, item.unitPrice, item.discountPercent ?? 0, item.taxRate ?? 0,
        ],
      );
    }
    return id;
  });
}

export function randomTokenHash(): string {
  return (randomUUID() + randomUUID()).replace(/-/g, "");
}

/** Sends a draft as the given member; returns the token hash and delivery follow-up id. */
export async function sendQuote(
  userId: string,
  quoteId: string,
  sendEmail = true,
): Promise<{ tokenHash: string; deliveryId: string | null }> {
  const tokenHash = randomTokenHash();
  const deliveryId = await asUser(userId, async (q) => {
    const r = await q<{ id: string | null }>(
      "select public.send_quotation($1, $2, $3) as id",
      [quoteId, tokenHash, sendEmail],
    );
    return r.rows[0].id;
  });
  return { tokenHash, deliveryId };
}

export async function getQuote(id: string) {
  const r = await admin("select * from public.quotations where id = $1", [id]);
  return r.rows[0];
}

/** Remove everything this test process created. */
export async function cleanup(): Promise<void> {
  if (createdOrgs.length) {
    await admin("delete from public.organizations where id = any($1::uuid[])", [createdOrgs]);
  }
  if (createdUsers.length) {
    await admin("delete from auth.users where id = any($1::uuid[])", [createdUsers]);
  }
  createdOrgs.length = 0;
  createdUsers.length = 0;
}

export async function closePool(): Promise<void> {
  await pool.end();
}

/** Matches a Postgres error by SQLSTATE and/or hint. */
export function pgError(match: { code?: string; hint?: string; message?: RegExp }) {
  return (error: unknown) => {
    const e = error as { code?: string; hint?: string; message?: string };
    if (match.code && e.code !== match.code) return false;
    if (match.hint && e.hint !== match.hint) return false;
    if (match.message && !match.message.test(e.message ?? "")) return false;
    return true;
  };
}
