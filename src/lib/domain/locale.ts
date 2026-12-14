/** Supported launch markets first, then other common options. */
export const COUNTRIES = [
  { code: "US", name: "United States" },
  { code: "CA", name: "Canada" },
  { code: "GB", name: "United Kingdom" },
  { code: "AU", name: "Australia" },
  { code: "NZ", name: "New Zealand" },
  { code: "IE", name: "Ireland" },
] as const;

export const CURRENCIES = [
  { code: "USD", name: "US dollar" },
  { code: "CAD", name: "Canadian dollar" },
  { code: "GBP", name: "Pound sterling" },
  { code: "AUD", name: "Australian dollar" },
  { code: "NZD", name: "New Zealand dollar" },
  { code: "EUR", name: "Euro" },
] as const;

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code) as [string, ...string[]];
export const CURRENCY_CODES = CURRENCIES.map((c) => c.code) as [string, ...string[]];

const DEFAULT_CURRENCY: Record<string, string> = {
  US: "USD", CA: "CAD", GB: "GBP", AU: "AUD", NZ: "NZD", IE: "EUR",
};

export function defaultCurrencyFor(country: string): string {
  return DEFAULT_CURRENCY[country] ?? "USD";
}

const LOCALES: Record<string, string> = {
  US: "en-US", CA: "en-CA", GB: "en-GB", AU: "en-AU", NZ: "en-NZ", IE: "en-IE",
};

export function localeFor(country: string | null | undefined): string {
  return (country && LOCALES[country]) || "en-US";
}

export function countryName(code: string | null | undefined): string {
  return COUNTRIES.find((c) => c.code === code)?.name ?? code ?? "";
}

/** Formats a YYYY-MM-DD date without timezone shifts. */
export function formatDate(date: string | null | undefined, locale = "en-US"): string {
  if (!date) return "—";
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "—";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatDateTime(iso: string | null | undefined, locale = "en-US"): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: "UTC", timeZoneName: "short",
  }).format(date);
}
