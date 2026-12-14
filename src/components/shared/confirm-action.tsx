"use client";

import { useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";

/**
 * A button that runs a Server Action, optionally behind a confirmation
 * dialog, and reports the outcome with a toast.
 */
export function ConfirmAction({
  action,
  confirm,
  children,
  refresh = true,
  ...buttonProps
}: {
  action: () => Promise<ActionResult<unknown> | void>;
  /** When set, the user must confirm before the action runs. */
  confirm?: { title: string; description: ReactNode; confirmLabel: string; destructive?: boolean };
  refresh?: boolean;
  children: ReactNode;
} & Omit<ComponentProps<typeof Button>, "onClick" | "children">) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = () =>
    startTransition(async () => {
      let result: ActionResult<unknown> | void;
      try {
        result = await action();
      } catch (e) {
        const digest = (e as { digest?: unknown } | null)?.digest;
        if (typeof digest === "string" && digest.startsWith("NEXT_")) throw e;
        toast.error("Something went wrong. Please try again.");
        setOpen(false);
        return;
      }
      setOpen(false);
      if (!result) return; // redirected
      if (result.ok) {
        if (result.message) toast.success(result.message);
        if (refresh) router.refresh();
      } else {
        toast.error(result.error);
      }
    });

  if (!confirm) {
    return (
      <Button {...buttonProps} disabled={pending || buttonProps.disabled} onClick={run}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {children}
      </Button>
    );
  }

  return (
    <>
      <Button {...buttonProps} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button variant={confirm.destructive ? "destructive" : "default"} disabled={pending} onClick={run}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {confirm.confirmLabel}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
