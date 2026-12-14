"use client";

import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { ResponsiveContainer } from "recharts";

// Validated as a colour-blind-safe pair on a white surface (dataviz palette check).
const QUOTED = "#2a78d0";
const ACCEPTED = "#1a9e6f";

export type MonthlyPoint = { label: string; quoted: number; accepted: number };

function compact(value: number, currency: string, locale: string) {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(value);
  } catch {
    return String(value);
  }
}

function full(value: number, currency: string, locale: string) {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
  } catch {
    return String(value);
  }
}

export function ValueChart({ data, currency, locale }: { data: MonthlyPoint[]; currency: string; locale: string }) {
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: QUOTED }} /> Quoted</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: ACCEPTED }} /> Accepted</span>
      </figcaption>
      <div className="h-56 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 224 }}>
          <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="#e5e9f0" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#64748b" }} />
            <YAxis width={56} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#64748b" }} tickFormatter={(v: number) => compact(v, currency, locale)} />
            <Tooltip
              cursor={{ fill: "#f1f5f9" }}
              formatter={(value, name) => [full(Number(value), currency, locale), name]}
              contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12, color: "#0f172a" }}
              labelStyle={{ fontWeight: 600, marginBottom: 2 }}
              itemStyle={{ color: "#0f172a" }}
            />
            <Bar dataKey="quoted" name="Quoted" fill={QUOTED} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="accepted" name="Accepted" fill={ACCEPTED} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* Table view of the same data for screen readers. */}
      <table className="sr-only">
        <caption>Quoted and accepted value by month</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Quoted</th><th scope="col">Accepted</th></tr></thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}><th scope="row">{d.label}</th><td>{full(d.quoted, currency, locale)}</td><td>{full(d.accepted, currency, locale)}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
