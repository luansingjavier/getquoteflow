"use client";

import { useEffect } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Field, fieldAria, FormError, NativeSelect } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import { calculateQuote, formatMoney } from "@/lib/domain/money";
import { quoteSchema, type QuoteItemValues, type QuoteValues } from "@/lib/validation/quote";

export type CustomerOption = { id: string; name: string; company: string };

export function QuoteForm({
  customers,
  defaultValues,
  defaultTaxRate,
  currency,
  locale,
  action,
  cancelHref,
  submitLabel,
}: {
  customers: CustomerOption[];
  defaultValues: QuoteValues;
  defaultTaxRate: string;
  currency: string;
  locale: string;
  action: (values: QuoteValues) => Promise<ActionResult | void>;
  cancelHref: string;
  submitLabel: string;
}) {
  const form = useForm<QuoteValues>({ resolver: zodResolver(quoteSchema), defaultValues });
  const { fields, append, remove, move } = useFieldArray({ control: form.control, name: "items" });
  const { onSubmit, pending, error } = useActionForm(form, action);
  const e = form.formState.errors;

  const items = useWatch({ control: form.control, name: "items" }) ?? [];
  const discountType = useWatch({ control: form.control, name: "discountType" });
  const discountValue = useWatch({ control: form.control, name: "discountValue" });

  // Warn before a reload or tab close throws away unsaved edits.
  const isDirty = form.formState.isDirty;
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  // Live preview only. The saved totals are always recomputed by the database.
  const totals = calculateQuote(
    items.map((i) => ({ quantity: i?.quantity ?? "", unitPrice: i?.unitPrice ?? "", discountPercent: i?.discountPercent, taxRate: i?.taxRate })),
    { type: discountType, value: discountValue ?? "0" },
  );
  const money = (v: string) => formatMoney(v, currency, locale);

  const blankItem = (): QuoteItemValues => ({
    description: "", quantity: "1", unit: "", unitPrice: "", discountPercent: "", taxRate: defaultTaxRate,
  });

  const itemsError = e.items?.message ?? e.items?.root?.message;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-6">
        <FormError message={error} />

        <section aria-labelledby="details" className="rounded-xl border border-border bg-card p-5">
          <h2 id="details" className="mb-4 text-sm font-semibold">Details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="customerId" label="Customer" error={e.customerId?.message}>
              <NativeSelect {...fieldAria("customerId", e.customerId?.message)} {...form.register("customerId")}>
                <option value="">Choose a customer…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.company ? ` — ${c.company}` : ""}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="title" label="Job title" optional error={e.title?.message}>
              <Input placeholder="e.g. Roof repair, 12 Elm Street" {...fieldAria("title", e.title?.message)} {...form.register("title")} />
            </Field>
            <Field id="issueDate" label="Issue date" error={e.issueDate?.message}>
              <Input type="date" {...fieldAria("issueDate", e.issueDate?.message)} {...form.register("issueDate")} />
            </Field>
            <Field id="expiryDate" label="Valid until" optional error={e.expiryDate?.message} hint="The customer can respond through this date.">
              <Input type="date" {...fieldAria("expiryDate", e.expiryDate?.message, "x")} {...form.register("expiryDate")} />
            </Field>
          </div>
        </section>

        <section aria-labelledby="items" className="rounded-xl border border-border bg-card p-5">
          <h2 id="items" className="mb-4 text-sm font-semibold">Line items</h2>
          {itemsError ? <p role="alert" className="mb-3 text-xs text-destructive">{itemsError}</p> : null}
          <ol className="space-y-4">
            {fields.map((field, index) => {
              const ie = e.items?.[index];
              const id = (name: string) => `items-${index}-${name}`;
              return (
                <li key={field.id} className="rounded-lg border border-border p-3">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-12">
                    <Field id={id("description")} label="Description" error={ie?.description?.message} className="col-span-2 sm:col-span-12">
                      <Textarea rows={2} className="min-h-0" {...fieldAria(id("description"), ie?.description?.message)} {...form.register(`items.${index}.description`)} />
                    </Field>
                    <Field id={id("quantity")} label="Qty" error={ie?.quantity?.message} className="sm:col-span-2">
                      <Input inputMode="decimal" className="tabular-nums" {...fieldAria(id("quantity"), ie?.quantity?.message)} {...form.register(`items.${index}.quantity`)} />
                    </Field>
                    <Field id={id("unit")} label="Unit" error={ie?.unit?.message} className="sm:col-span-2">
                      <Input placeholder="hr, ea…" {...fieldAria(id("unit"), ie?.unit?.message)} {...form.register(`items.${index}.unit`)} />
                    </Field>
                    <Field id={id("unitPrice")} label={`Unit price (${currency})`} error={ie?.unitPrice?.message} className="sm:col-span-3">
                      <Input inputMode="decimal" className="tabular-nums" {...fieldAria(id("unitPrice"), ie?.unitPrice?.message)} {...form.register(`items.${index}.unitPrice`)} />
                    </Field>
                    <Field id={id("discountPercent")} label="Discount %" error={ie?.discountPercent?.message} className="sm:col-span-2">
                      <Input inputMode="decimal" placeholder="0" className="tabular-nums" {...fieldAria(id("discountPercent"), ie?.discountPercent?.message)} {...form.register(`items.${index}.discountPercent`)} />
                    </Field>
                    <Field id={id("taxRate")} label="Tax %" error={ie?.taxRate?.message} className="sm:col-span-3">
                      <Input inputMode="decimal" placeholder="0" className="tabular-nums" {...fieldAria(id("taxRate"), ie?.taxRate?.message)} {...form.register(`items.${index}.taxRate`)} />
                    </Field>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="flex gap-1">
                      <Button type="button" variant="ghost" size="icon" aria-label={`Move item ${index + 1} up`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Move item ${index + 1} down`} disabled={index === fields.length - 1} onClick={() => move(index, index + 1)}>
                        <ArrowDown aria-hidden />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${index + 1}`} disabled={fields.length === 1} onClick={() => remove(index)}>
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Line total <span className="ml-1 font-medium text-foreground tabular-nums">{money(totals.lines[index]?.total ?? "0")}</span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
          <Button type="button" variant="outline" className="mt-4" disabled={fields.length >= 100} onClick={() => append(blankItem())}>
            <Plus aria-hidden /> Add line item
          </Button>
        </section>

        <section aria-labelledby="extras" className="rounded-xl border border-border bg-card p-5">
          <h2 id="extras" className="mb-4 text-sm font-semibold">Discount, notes and terms</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="discountType" label="Quote discount" error={e.discountType?.message}>
              <NativeSelect {...fieldAria("discountType", e.discountType?.message)} {...form.register("discountType", {
                // The amount field disappears for "No discount"; clear it so a
                // leftover invalid value cannot block saving invisibly.
                onChange: (event) => {
                  if (event.target.value === "none") form.setValue("discountValue", "0", { shouldValidate: true });
                },
              })}>
                <option value="none">No discount</option>
                <option value="percent">Percentage</option>
                <option value="fixed">Fixed amount</option>
              </NativeSelect>
            </Field>
            {discountType !== "none" ? (
              <Field id="discountValue" label={discountType === "percent" ? "Discount %" : `Discount amount (${currency})`} error={e.discountValue?.message}>
                <Input inputMode="decimal" className="tabular-nums" {...fieldAria("discountValue", e.discountValue?.message)} {...form.register("discountValue")} />
              </Field>
            ) : null}
            <Field id="notes" label="Notes for the customer" optional error={e.notes?.message} className="sm:col-span-2">
              <Textarea rows={3} {...fieldAria("notes", e.notes?.message)} {...form.register("notes")} />
            </Field>
            <Field id="terms" label="Terms" optional error={e.terms?.message} className="sm:col-span-2">
              <Textarea rows={3} {...fieldAria("terms", e.terms?.message)} {...form.register("terms")} />
            </Field>
            <Field id="internalNotes" label="Internal notes" optional error={e.internalNotes?.message} hint="Only your team sees these. Never shown to the customer." className="sm:col-span-2">
              <Textarea rows={2} {...fieldAria("internalNotes", e.internalNotes?.message, "x")} {...form.register("internalNotes")} />
            </Field>
          </div>
        </section>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-3 text-sm font-semibold">Summary</h2>
          <dl className="space-y-2 text-sm" aria-live="polite">
            <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{money(totals.subtotal)}</dd></div>
            {discountType !== "none" ? (
              <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums">−{money(totals.discountTotal)}</dd></div>
            ) : null}
            <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular-nums">{money(totals.taxTotal)}</dd></div>
            <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(totals.total)}</dd></div>
          </dl>
          <div className="mt-5 flex flex-col gap-2">
            <SubmitButton pending={pending} size="lg">{submitLabel}</SubmitButton>
            <Link href={cancelHref} className={buttonVariants({ variant: "outline", size: "lg" })}>Cancel</Link>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Saved as a draft. Nothing is sent to the customer until you choose Send.</p>
        </div>
      </aside>
    </form>
  );
}
