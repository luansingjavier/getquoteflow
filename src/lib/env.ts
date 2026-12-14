import "server-only";

/**
 * Central, typed access to environment variables. Optional integrations
 * (email, billing) report themselves as "not configured" instead of throwing,
 * so the app runs without them and never pretends they work.
 */

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. See .env.example and README.md.`,
    );
  }
  return value;
}

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export function supabaseUrl(): string {
  return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function supabasePublishableKey(): string {
  return required(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

/** Server-only. Never import this value into client code. */
export function supabaseServiceRoleKey(): string {
  return required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Secret used to derive public quote link tokens (HMAC). At least 32 chars. */
export function quoteTokenSecret(): string {
  const value = required("QUOTE_TOKEN_SECRET", process.env.QUOTE_TOKEN_SECRET);
  if (value.length < 32) {
    throw new Error("QUOTE_TOKEN_SECRET must be at least 32 characters long.");
  }
  return value;
}

export function cronSecret(): string | null {
  return process.env.CRON_SECRET || null;
}

export type EmailConfig = { apiKey: string; from: string };

export function emailConfig(): EmailConfig | null {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

export type PaddleConfig = {
  environment: "sandbox" | "production";
  apiKey: string;
  webhookSecret: string;
  clientToken: string;
  prices: { starter: string; professional: string; business: string };
};

/** Billing is enabled only when every Paddle variable is present. */
export function paddleConfig(): PaddleConfig | null {
  const e = process.env;
  const environment = e.PADDLE_ENVIRONMENT === "production" ? "production" : "sandbox";
  if (
    !e.PADDLE_API_KEY ||
    !e.PADDLE_WEBHOOK_SECRET ||
    !e.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ||
    !e.PADDLE_PRICE_STARTER ||
    !e.PADDLE_PRICE_PROFESSIONAL ||
    !e.PADDLE_PRICE_BUSINESS
  ) {
    return null;
  }
  return {
    environment,
    apiKey: e.PADDLE_API_KEY,
    webhookSecret: e.PADDLE_WEBHOOK_SECRET,
    clientToken: e.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN,
    prices: {
      starter: e.PADDLE_PRICE_STARTER,
      professional: e.PADDLE_PRICE_PROFESSIONAL,
      business: e.PADDLE_PRICE_BUSINESS,
    },
  };
}
