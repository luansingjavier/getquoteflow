"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Field, fieldAria, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { respondToQuoteAction } from "./actions";

export function ResponseForm({ token, total, defaultName }: { token: string; total: string; defaultName: string }) {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [note, setNote] = useState("");
  const [declining, setDeclining] = useState(false);
  const [pending, startTransition] = useTransition();
  const [pendingAction, setPendingAction] = useState<"accepted" | "rejected" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();

  const submit = (action: "accepted" | "rejected") => {
    if (!name.trim()) {
      setNameError("Enter your name");
      return;
    }
    setNameError(undefined);
    setError(null);
    setPendingAction(action);
    startTransition(async () => {
      try {
        const result = await respondToQuoteAction(token, { action, name, note });
        if (!result.ok) {
          setError(result.error);
          setNameError(result.fieldErrors?.name);
        }
      } catch {
        setError("Something went wrong. Please try again.");
      }
      // Either way, show the quote's current state from the server.
      router.refresh();
    });
  };

  return (
    <form onSubmit={(e) => e.preventDefault()} noValidate className="space-y-4">
      <FormError message={error} />
      <Field id="name" label="Your full name" error={nameError} hint="Recorded with your response.">
        <Input
          autoComplete="name"
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          className="h-10 text-base"
          {...fieldAria("name", nameError, "x")}
        />
      </Field>
      <Field id="note" label={declining ? "Reason for declining" : "Message"} optional>
        <Textarea id="note" rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} className="text-base" />
      </Field>

      {declining ? (
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="button" variant="destructive" className="h-11 flex-1 text-base" disabled={pending} onClick={() => submit("rejected")}>
            {pending && pendingAction === "rejected" ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Confirm decline
          </Button>
          <Button type="button" variant="outline" className="h-11 flex-1 text-base" disabled={pending} onClick={() => setDeclining(false)}>
            Go back
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="button" className="h-11 flex-1 text-base" disabled={pending} onClick={() => submit("accepted")}>
            {pending && pendingAction === "accepted" ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Accept quote · {total}
          </Button>
          <Button type="button" variant="outline" className="h-11 flex-1 text-base" disabled={pending} onClick={() => setDeclining(true)}>
            Decline
          </Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        By accepting, you confirm that you agree to this quote and its terms. Your name and the time of your response are recorded.
      </p>
    </form>
  );
}
