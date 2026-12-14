import { quotePdfFilename, renderQuotePdf } from "@/lib/pdf/quote-pdf";
import { appUrl } from "@/lib/env";
import { checkRateLimit, getPublicQuote } from "@/lib/services/public-quote";
import { clientIp } from "@/lib/services/request";

/** Customer download of the quote PDF, authorised by the link token. */
export async function GET(_request: Request, { params }: RouteContext<"/q/[token]/pdf">) {
  const { token } = await params;

  if (!(await checkRateLimit(`pdf:ip:${await clientIp()}`, 20, 60))) {
    return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  }

  const result = await getPublicQuote(token);
  if (!result) return new Response("Not found", { status: 404 });

  const pdf = await renderQuotePdf(result.document, `${appUrl()}/q/${token}`);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${quotePdfFilename(result.document)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
      "Referrer-Policy": "no-referrer",
    },
  });
}
