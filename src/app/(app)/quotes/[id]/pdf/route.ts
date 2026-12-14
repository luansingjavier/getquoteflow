import { getOrgContext } from "@/lib/auth/session";
import { quotePdfFilename, renderQuotePdf } from "@/lib/pdf/quote-pdf";
import { publicQuoteUrl } from "@/lib/services/public-quote";
import { getQuoteDetail, quoteDetailToDocument } from "@/lib/services/quotes";
import { uuidSchema } from "@/lib/validation/customer";

/** Member download of a quote PDF. Scoped to the caller's organization. */
export async function GET(_request: Request, { params }: RouteContext<"/quotes/[id]/pdf">) {
  const ctx = await getOrgContext();
  if (!ctx) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return new Response("Not found", { status: 404 });
  const detail = await getQuoteDetail(ctx, id);
  if (!detail) return new Response("Not found", { status: 404 });

  const document = quoteDetailToDocument(ctx, detail);
  const publicUrl = detail.quotation.status === "draft" ? null : publicQuoteUrl(detail.quotation.id);
  const pdf = await renderQuotePdf(document, publicUrl);

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${quotePdfFilename(document)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
