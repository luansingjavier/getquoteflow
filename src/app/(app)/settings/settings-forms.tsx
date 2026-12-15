"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Trash2, Upload, UserMinus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Field, fieldAria, FormError, NativeSelect } from "@/components/forms/field";
import { OrganizationFields } from "@/components/forms/organization-fields";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addMemberSchema, organizationProfileSchema, quoteSettingsSchema,
  type AddMemberValues, type OrganizationProfileValues, type QuoteSettingsValues,
} from "@/lib/validation/organization";
import type { z } from "zod";
import type { TeamMember } from "@/lib/services/settings";

type QuoteSettingsOutput = z.output<typeof quoteSettingsSchema>;
import {
  addMemberAction, removeLogoAction, removeMemberAction, setMemberRoleAction, updateProfileAction,
  updateQuoteSettingsAction, uploadLogoAction,
} from "./actions";

export function ProfileForm({ defaultValues, canEdit }: { defaultValues: OrganizationProfileValues; canEdit: boolean }) {
  const router = useRouter();
  const form = useForm<OrganizationProfileValues>({ resolver: zodResolver(organizationProfileSchema), defaultValues });
  const { onSubmit, pending, error } = useActionForm(form, updateProfileAction, {
    onSuccess: (_d, message) => {
      toast.success(message ?? "Saved.");
      router.refresh();
    },
  });
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormError message={error} />
      <fieldset disabled={!canEdit} className="min-w-0">
        <OrganizationFields form={form} />
      </fieldset>
      {canEdit ? <div className="flex justify-end"><SubmitButton pending={pending} size="lg">Save profile</SubmitButton></div> : null}
    </form>
  );
}

export function LogoForm({ logoUrl, canEdit }: { logoUrl: string | null; canEdit: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const upload = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > 512 * 1024) {
      setError("The logo must be 512 KB or smaller.");
      return;
    }
    const data = new FormData();
    data.set("logo", file);
    startTransition(async () => {
      const result = await uploadLogoAction(data).catch(() => null);
      if (input.current) input.current.value = "";
      if (!result) setError("Upload failed. Please try again.");
      else if (!result.ok) setError(result.error);
      else {
        toast.success(result.message ?? "Logo updated.");
        router.refresh();
      }
    });
  };

  return (
    <div className="space-y-3">
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-16 w-40 items-center justify-center rounded-lg border border-dashed border-border bg-muted/50 p-2">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote logo of unknown size
            <img src={logoUrl} alt="Current logo" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">No logo</span>
          )}
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              id="logo-file"
              aria-label="Choose a logo image"
              onChange={(e) => upload(e.target.files?.[0])}
            />
            <Button type="button" variant="outline" disabled={pending} onClick={() => input.current?.click()}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} {logoUrl ? "Replace logo" : "Upload logo"}
            </Button>
            {logoUrl ? (
              <ConfirmAction variant="ghost" action={removeLogoAction} confirm={{ title: "Remove the logo?", description: "Quotes and PDFs will show your business name only.", confirmLabel: "Remove logo", destructive: true }}>
                <Trash2 aria-hidden /> Remove
              </ConfirmAction>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">PNG, JPEG or WebP, up to 512 KB. Shown on quotes, PDFs and the customer page.</p>
    </div>
  );
}

export function QuoteSettingsForm({
  defaultValues, canEdit, remindersAvailable,
}: { defaultValues: QuoteSettingsValues; canEdit: boolean; remindersAvailable: boolean }) {
  const router = useRouter();
  const form = useForm<QuoteSettingsValues, unknown, QuoteSettingsOutput>({ resolver: zodResolver(quoteSettingsSchema), defaultValues });
  const { onSubmit, pending, error } = useActionForm(form, updateQuoteSettingsAction, {
    onSuccess: (_d, message) => {
      toast.success(message ?? "Saved.");
      router.refresh();
    },
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormError message={error} />
      <fieldset disabled={!canEdit} className="grid min-w-0 gap-4 sm:grid-cols-3">
        <Field id="quotePrefix" label="Number prefix" error={e.quotePrefix?.message} hint="e.g. Q- gives Q-0001">
          <Input {...fieldAria("quotePrefix", e.quotePrefix?.message, "x")} {...form.register("quotePrefix")} />
        </Field>
        <Field id="nextQuoteNumber" label="Next number" error={e.nextQuoteNumber?.message}>
          <Input inputMode="numeric" {...fieldAria("nextQuoteNumber", e.nextQuoteNumber?.message)} {...form.register("nextQuoteNumber")} />
        </Field>
        <Field id="defaultValidityDays" label="Valid for (days)" error={e.defaultValidityDays?.message}>
          <Input inputMode="numeric" {...fieldAria("defaultValidityDays", e.defaultValidityDays?.message)} {...form.register("defaultValidityDays")} />
        </Field>
        <Field id="defaultTerms" label="Default terms" optional error={e.defaultTerms?.message} className="sm:col-span-3" hint="Pre-filled on new quotes.">
          <Textarea rows={4} {...fieldAria("defaultTerms", e.defaultTerms?.message, "x")} {...form.register("defaultTerms")} />
        </Field>
        <div className="space-y-3 sm:col-span-3">
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" {...form.register("remindersEnabled")} />
            <span>
              Send automatic reminders
              <span className="block text-xs text-muted-foreground">
                {remindersAvailable
                  ? "Customers who have not responded get a reminder email. Reminders stop when they respond or the quote expires."
                  : "Reminders are not included in your current plan."}
              </span>
            </span>
          </label>
          <Field id="reminderDays" label="Remind after (days since sending)" error={e.reminderDays?.message} hint="Up to 5 values, separated by commas. Example: 3, 7" className="max-w-xs">
            <Input inputMode="numeric" {...fieldAria("reminderDays", e.reminderDays?.message, "x")} {...form.register("reminderDays")} />
          </Field>
        </div>
      </fieldset>
      {canEdit ? <div className="flex justify-end"><SubmitButton pending={pending} size="lg">Save quote settings</SubmitButton></div> : null}
    </form>
  );
}

const ROLE_LABEL = { owner: "Owner", admin: "Admin", member: "Member" } as const;

export function TeamSection({
  members, currentUserId, canManage, seatsUsed, seatLimit,
}: { members: TeamMember[]; currentUserId: string; canManage: boolean; seatsUsed: number; seatLimit: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<AddMemberValues>({ resolver: zodResolver(addMemberSchema), defaultValues: { email: "", role: "member" } });
  const { onSubmit, pending: adding, error } = useActionForm(form, addMemberAction, {
    onSuccess: (_d, message) => {
      toast.success(message ?? "Added.");
      form.reset();
      router.refresh();
    },
  });
  const e = form.formState.errors;
  const full = seatsUsed >= seatLimit;

  const changeRole = (membershipId: string, role: string) =>
    startTransition(async () => {
      const result = await setMemberRoleAction(membershipId, role);
      if (result.ok) toast.success(result.message ?? "Updated.");
      else toast.error(result.error);
      router.refresh();
    });

  return (
    <div className="space-y-5">
      <ul className="divide-y divide-border rounded-lg border border-border">
        {members.map((m) => (
          <li key={m.membershipId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{m.name || m.email}{m.userId === currentUserId ? <span className="font-normal text-muted-foreground"> (you)</span> : null}</p>
              <p className="truncate text-xs text-muted-foreground">{m.email}</p>
            </div>
            <div className="flex items-center gap-2">
              {canManage && m.role !== "owner" ? (
                <>
                  <NativeSelect aria-label={`Role for ${m.name || m.email}`} className="w-28" value={m.role} disabled={pending} onChange={(ev) => changeRole(m.membershipId, ev.target.value)}>
                    <option value="admin">Admin</option>
                    <option value="member">Member</option>
                  </NativeSelect>
                  <ConfirmAction
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${m.name || m.email}`}
                    action={() => removeMemberAction(m.membershipId)}
                    confirm={{ title: `Remove ${m.name || m.email}?`, description: "They immediately lose access to this workspace. Their past activity is kept.", confirmLabel: "Remove", destructive: true }}
                  >
                    <UserMinus aria-hidden />
                  </ConfirmAction>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">{ROLE_LABEL[m.role]}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{seatsUsed} of {seatLimit} users on your plan.</p>

      {canManage ? (
        <form onSubmit={onSubmit} noValidate className="space-y-3">
          <FormError message={error} />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <Field id="member-email" label="Add a teammate by email" error={e.email?.message} hint="They need a GetQuoteFlow account first." className="flex-1">
              <Input type="email" autoComplete="off" disabled={full} {...fieldAria("member-email", e.email?.message, "x")} {...form.register("email")} />
            </Field>
            <Field id="member-role" label="Role" className="sm:w-32">
              <NativeSelect id="member-role" disabled={full} {...form.register("role")}>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </NativeSelect>
            </Field>
            <SubmitButton pending={adding} disabled={full} size="lg" className="sm:mt-6">Add</SubmitButton>
          </div>
          {full ? <p className="text-xs text-amber-700">You have reached the user limit for your plan.</p> : null}
        </form>
      ) : (
        <p className="text-xs text-muted-foreground">Only an owner can add or remove team members.</p>
      )}
    </div>
  );
}
