import "server-only";
import { Resend } from "resend";
import { emailConfig } from "@/lib/env";

export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Sender display name; the address always comes from EMAIL_FROM. */
  fromName?: string;
  attachments?: { filename: string; content: Buffer }[];
  /** The provider drops a second send with the same key (24h window). */
  idempotencyKey: string;
};

export type EmailTransport = {
  send(email: OutgoingEmail): Promise<{ id: string }>;
};

/** "Acme Roofing <quotes@example.com>" using the configured address. */
export function fromHeader(configuredFrom: string, displayName?: string): string {
  const address = configuredFrom.match(/<([^>]+)>/)?.[1] ?? configuredFrom.trim();
  if (!displayName) return configuredFrom;
  const safeName = displayName.replace(/[\r\n"<>\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return safeName ? `${safeName} <${address}>` : configuredFrom;
}

/** Resend transport, or null when email is not configured. */
export function resendTransport(): EmailTransport | null {
  const config = emailConfig();
  if (!config) return null;
  const resend = new Resend(config.apiKey);

  return {
    async send(email) {
      const { data, error } = await resend.emails.send(
        {
          from: fromHeader(config.from, email.fromName),
          to: email.to,
          subject: email.subject,
          html: email.html,
          text: email.text,
          replyTo: email.replyTo || undefined,
          attachments: email.attachments,
        },
        { idempotencyKey: email.idempotencyKey },
      );
      if (error || !data) {
        throw new Error(error ? `${error.name}: ${error.message}` : "Email provider returned no result");
      }
      return { id: data.id };
    },
  };
}
