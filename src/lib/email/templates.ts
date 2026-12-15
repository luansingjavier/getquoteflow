import { formatDate, localeFor } from "@/lib/domain/locale";
import { formatMoney } from "@/lib/domain/money";
import type { QuoteDocument } from "@/lib/domain/quote-document";

/**
 * Email content for quote delivery and reminders. Pure functions; every
 * piece of user-supplied text is HTML-escaped before it reaches the markup.
 */

export type EmailContent = { subject: string; html: string; text: string };

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Subjects must be a single line (prevents header injection). */
function oneLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

function layout(doc: QuoteDocument, heading: string, intro: string, publicUrl: string): string {
  const locale = localeFor(doc.organization.country);
  const total = formatMoney(doc.quote.total, doc.quote.currency, locale);
  const rows: [string, string][] = [
    ["Quote", doc.quote.number],
    ...(doc.quote.title ? ([["For", doc.quote.title]] as [string, string][]) : []),
    ["Total", total],
    ...(doc.quote.expiryDate ? ([["Valid until", formatDate(doc.quote.expiryDate, locale)]] as [string, string][]) : []),
  ];
  const e = escapeHtml;
  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;">
    <tr><td style="padding:28px;">
      <p style="margin:0 0 4px;font-size:13px;color:#64748b;">${e(doc.organization.name)}</p>
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">${e(heading)}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">${e(intro)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 24px;border-top:1px solid #e2e8f0;">
        ${rows
          .map(
            ([label, value]) =>
              `<tr><td style="padding:8px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">${e(label)}</td><td style="padding:8px 0;border-bottom:1px solid #e2e8f0;font-size:14px;text-align:right;font-weight:600;">${e(value)}</td></tr>`,
          )
          .join("\n        ")}
      </table>
      <a href="${e(publicUrl)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:11px 20px;border-radius:6px;">View quote</a>
      <p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#64748b;">You can review the details and accept or decline online. No account is needed.</p>
      <p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#94a3b8;word-break:break-all;">If the button does not work, copy this link: ${e(publicUrl)}</p>
    </td></tr>
  </table>
  <p style="max-width:520px;margin:16px auto 0;font-size:12px;color:#94a3b8;text-align:center;">Sent by ${e(doc.organization.name)} using GetQuoteFlow.</p>
</body>
</html>`;
}

function textBody(doc: QuoteDocument, intro: string, publicUrl: string): string {
  const locale = localeFor(doc.organization.country);
  return [
    intro,
    "",
    `Quote: ${doc.quote.number}`,
    doc.quote.title ? `For: ${doc.quote.title}` : null,
    `Total: ${formatMoney(doc.quote.total, doc.quote.currency, locale)}`,
    doc.quote.expiryDate ? `Valid until: ${formatDate(doc.quote.expiryDate, locale)}` : null,
    "",
    `View, accept or decline online: ${publicUrl}`,
    "",
    `— ${doc.organization.name}`,
  ]
    .filter((line) => line !== null)
    .join("\n");
}

export function deliveryEmail(doc: QuoteDocument, publicUrl: string): EmailContent {
  const intro = `Hi ${doc.customer.name}, here is your quote from ${doc.organization.name}.`;
  return {
    subject: oneLine(`Quote ${doc.quote.number} from ${doc.organization.name}`),
    html: layout(doc, `Your quote ${doc.quote.number}`, intro, publicUrl),
    text: textBody(doc, intro, publicUrl),
  };
}

export function reminderEmail(doc: QuoteDocument, publicUrl: string): EmailContent {
  const locale = localeFor(doc.organization.country);
  const until = doc.quote.expiryDate ? ` It is valid until ${formatDate(doc.quote.expiryDate, locale)}.` : "";
  const intro = `Hi ${doc.customer.name}, a quick reminder that your quote from ${doc.organization.name} is waiting for your response.${until}`;
  return {
    subject: oneLine(`Reminder: quote ${doc.quote.number} from ${doc.organization.name}`),
    html: layout(doc, `Reminder: quote ${doc.quote.number}`, intro, publicUrl),
    text: textBody(doc, intro, publicUrl),
  };
}
