import { existsSync } from "node:fs";

// Integration tests talk to the local Supabase stack; load its settings.
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}
process.env.QUOTE_TOKEN_SECRET ??= "test-only-secret-0123456789abcdef-0123456789";
