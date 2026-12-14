"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleCheck, CircleX, Copy, Files, Loader2, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SendEmailOutcome } from "@/lib/services/send-quote";
import { deleteQuoteAction, duplicateQuoteAction, recordResponseAction, sendQuoteAction } from "../actions";

export function CopyLinkButton({ url, label = "Copy link" }: { url: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          toast.success("Link copied.");
          setTimeout(() => setCopied(false), 2000);
        } catch {
          toast.error("Could not copy. Select the link and copy it manually.");
        }
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {label}
    </Button>
  );
}

const EMAIL_OUTCOME: Record<SendEmailOutcome, { tone: "success" | "warning"; text: string }> = {
  sent: { tone: "success", text: "The quote was emailed to the customer." },
  queued: { tone: "warning", text: "The email could not be sent right now. It will be retried automatically; you can also share the link below." },
  failed: { tone: "warning", text: "The email could not be sent. Share the link below instead." },
  not_requested: { tone: "success", text: "No email was sent. Share the link below with your customer." },
  not_configured: { tone: "warning", text: "Email sending is not set up, so no email was sent. Share the link below with your customer." },
  no_address: { tone: "warning", text: "This customer has no email address, so no email was sent. Share the link below." },
};

export function SendQuoteButton({
  id, number, customerName, customerEmail, emailEnabled,
}: {
  id: string; number: string; customerName: string; customerEmail: string; emailEnabled: boolean;
}) {
  const router = useRouter();
  const canEmail = emailEnabled && customerEmail !== "";
  const [open, setOpen] = useState(false);
  const [sendEmail, setSendEmail] = useState(canEmail);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ publicUrl: string; email: SendEmailOutcome } | null>(null);

  const close = () => {
    if (pending) return;
    setOpen(false);
    if (result) router.refresh();
  };

  const send = () =>
    startTransition(async () => {
      setError(null);
      const r = await sendQuoteAction(id, sendEmail && canEmail);
      if (r.ok) setResult(r.data);
      else setError(r.error);
    });

  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)}>
        <Send aria-hidden /> Send
      </Button>
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
          {result ? (
            <>
              <DialogHeader>
                <DialogTitle>Quote {number} sent</DialogTitle>
                <DialogDescription className={EMAIL_OUTCOME[result.email].tone === "warning" ? "text-amber-700" : undefined}>
                  {EMAIL_OUTCOME[result.email].text}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <label htmlFor="public-link" className="text-xs font-medium text-muted-foreground">Customer link</label>
                <Input id="public-link" readOnly value={result.publicUrl} onFocus={(e) => e.currentTarget.select()} />
              </div>
              <DialogFooter>
                <CopyLinkButton url={result.publicUrl} />
                <Button size="lg" onClick={close}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Send quote {number}?</DialogTitle>
                <DialogDescription>
                  {customerName} will be able to view, accept or decline it through a private link. Once sent, the quote can no longer be edited.
                </DialogDescription>
              </DialogHeader>
              {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p> : null}
              <label className="flex items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                  checked={sendEmail && canEmail}
                  disabled={!canEmail || pending}
                  onChange={(e) => setSendEmail(e.target.checked)}
                />
                <span>
                  Email it to the customer
                  <span className="block text-xs text-muted-foreground">
                    {!emailEnabled
                      ? "Email sending is not set up yet. You will get a link to share instead."
                      : customerEmail
                        ? `To ${customerEmail}, with the PDF attached.`
                        : "This customer has no email address. You will get a link to share instead."}
                  </span>
                </span>
              </label>
              <DialogFooter>
                <Button variant="outline" size="lg" disabled={pending} onClick={close}>Cancel</Button>
                <Button size="lg" disabled={pending} onClick={send}>
                  {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send quote
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DuplicateQuoteButton({ id }: { id: string }) {
  return (
    <ConfirmAction variant="outline" size="lg" action={() => duplicateQuoteAction(id)}>
      <Files aria-hidden /> Duplicate
    </ConfirmAction>
  );
}

export function DeleteQuoteButton({ id, number }: { id: string; number: string }) {
  return (
    <ConfirmAction
      variant="destructive"
      size="lg"
      action={() => deleteQuoteAction(id)}
      confirm={{
        title: `Delete draft ${number}?`,
        description: "This permanently removes the draft and its line items. It cannot be undone.",
        confirmLabel: "Delete draft",
        destructive: true,
      }}
    >
      <Trash2 aria-hidden /> Delete
    </ConfirmAction>
  );
}

export function RecordResponseButtons({ id, number }: { id: string; number: string }) {
  return (
    <>
      <ConfirmAction
        variant="outline"
        size="lg"
        action={() => recordResponseAction(id, { status: "accepted", note: "" })}
        confirm={{
          title: `Mark ${number} as accepted?`,
          description: "Use this when the customer accepted outside the app, for example by phone. This is final and stops any reminders.",
          confirmLabel: "Mark as accepted",
        }}
      >
        <CircleCheck aria-hidden /> Mark accepted
      </ConfirmAction>
      <ConfirmAction
        variant="outline"
        size="lg"
        action={() => recordResponseAction(id, { status: "rejected", note: "" })}
        confirm={{
          title: `Mark ${number} as rejected?`,
          description: "Use this when the customer declined outside the app. This is final and stops any reminders.",
          confirmLabel: "Mark as rejected",
          destructive: true,
        }}
      >
        <CircleX aria-hidden /> Mark rejected
      </ConfirmAction>
    </>
  );
}
