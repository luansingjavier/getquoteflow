"use client";

import { useState, useTransition } from "react";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import type { ActionResult } from "@/lib/action-result";

/**
 * Runs a Server Action from a react-hook-form submit handler: tracks the
 * pending state, maps server-side field errors back onto the form, and
 * exposes a form-level error message.
 */
export function useActionForm<V extends FieldValues, T, O extends FieldValues = V>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- matches react-hook-form's own context default
  form: UseFormReturn<V, any, O>,
  // The server re-validates, so the action receives the raw form values.
  action: (values: V) => Promise<ActionResult<T> | void>,
  options: { onSuccess?: (data: T, message?: string) => void } = {},
) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const onSubmit = form.handleSubmit(() => {
    const values = form.getValues();
    setError(null);
    startTransition(async () => {
      let result: ActionResult<T> | void;
      try {
        result = await action(values as V);
      } catch (e) {
        // redirect() inside an action surfaces as a thrown navigation; rethrow it.
        if (isNextNavigation(e)) throw e;
        setError("Something went wrong. Please try again.");
        return;
      }
      if (!result) return; // the action redirected
      if (result.ok) {
        options.onSuccess?.(result.data, result.message);
        return;
      }
      setError(result.error);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(name as Path<V>, { type: "server", message });
      }
    });
  });

  return { onSubmit, pending, error, setError };
}

function isNextNavigation(e: unknown): boolean {
  const digest = (e as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"));
}
