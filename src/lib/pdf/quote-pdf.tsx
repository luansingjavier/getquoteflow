import "server-only";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatDate, localeFor } from "@/lib/domain/locale";
import { formatMoney } from "@/lib/domain/money";
import type { QuoteDocument } from "@/lib/domain/quote-document";
import { QUOTE_STATUS_LABELS } from "@/lib/domain/quote-status";

const NAVY = "#0f172a";
const MUTED = "#64748b";
const BORDER = "#e2e8f0";
const ACCENT = "#1d4ed8";

const s = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 56, paddingHorizontal: 40, fontSize: 9.5, fontFamily: "Helvetica", color: NAVY, lineHeight: 1.4 },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 24 },
  logo: { maxWidth: 140, maxHeight: 56, marginBottom: 8, objectFit: "contain" },
  orgName: { fontSize: 14, fontFamily: "Helvetica-Bold", lineHeight: 1.2, marginBottom: 5 },
  muted: { color: MUTED },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", color: ACCENT, textAlign: "right", lineHeight: 1.2, marginBottom: 10 },
  metaRow: { flexDirection: "row", justifyContent: "flex-end", marginTop: 2 },
  metaLabel: { color: MUTED, width: 70, textAlign: "right", marginRight: 8 },
  metaValue: { width: 90, textAlign: "right" },
  sectionLabel: { fontSize: 8, color: MUTED, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 3 },
  billTo: { marginBottom: 20 },
  bold: { fontFamily: "Helvetica-Bold" },
  tableHead: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: NAVY, paddingBottom: 5, fontFamily: "Helvetica-Bold", fontSize: 8.5 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: BORDER, paddingVertical: 6 },
  cDesc: { flex: 1, paddingRight: 8 },
  cQty: { width: 62, textAlign: "right" },
  cPrice: { width: 70, textAlign: "right" },
  cTax: { width: 44, textAlign: "right" },
  cTotal: { width: 78, textAlign: "right" },
  totals: { marginTop: 14, alignSelf: "flex-end", width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 },
  grandRow: { flexDirection: "row", justifyContent: "space-between", paddingTop: 7, marginTop: 5, borderTopWidth: 1, borderTopColor: NAVY, fontFamily: "Helvetica-Bold", fontSize: 12, lineHeight: 1.2 },
  block: { marginTop: 20 },
  respond: { marginTop: 24, padding: 12, borderWidth: 1, borderColor: BORDER, borderRadius: 4, backgroundColor: "#f8fafc" },
  link: { color: ACCENT },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTED },
});

export function QuotePdf({ doc, publicUrl }: { doc: QuoteDocument; publicUrl?: string | null }) {
  const locale = localeFor(doc.organization.country);
  const money = (v: string) => formatMoney(v, doc.quote.currency, locale);
  const hasLineDiscount = doc.items.some((i) => Number(i.discountPercent) > 0);
  const open = doc.quote.status === "sent" || doc.quote.status === "viewed" || doc.quote.status === "draft";

  return (
    <Document title={`Quote ${doc.quote.number}`} author={doc.organization.name} subject={doc.quote.title || `Quote ${doc.quote.number}`}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View style={{ maxWidth: 280 }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop */}
            {doc.organization.logoUrl ? <Image src={doc.organization.logoUrl} style={s.logo} /> : null}
            <Text style={s.orgName}>{doc.organization.name}</Text>
            {doc.organization.addressLines.map((line, i) => (
              <Text key={i} style={s.muted}>{line}</Text>
            ))}
            {doc.organization.phone ? <Text style={s.muted}>{doc.organization.phone}</Text> : null}
            {doc.organization.email ? <Text style={s.muted}>{doc.organization.email}</Text> : null}
          </View>
          <View>
            <Text style={s.title}>QUOTE</Text>
            <View style={s.metaRow}><Text style={s.metaLabel}>Number</Text><Text style={[s.metaValue, s.bold]}>{doc.quote.number}</Text></View>
            <View style={s.metaRow}><Text style={s.metaLabel}>Issued</Text><Text style={s.metaValue}>{formatDate(doc.quote.issueDate, locale)}</Text></View>
            {doc.quote.expiryDate ? (
              <View style={s.metaRow}><Text style={s.metaLabel}>Valid until</Text><Text style={s.metaValue}>{formatDate(doc.quote.expiryDate, locale)}</Text></View>
            ) : null}
            {!open ? (
              <View style={s.metaRow}><Text style={s.metaLabel}>Status</Text><Text style={[s.metaValue, s.bold]}>{QUOTE_STATUS_LABELS[doc.quote.status]}</Text></View>
            ) : null}
          </View>
        </View>

        <View style={s.billTo}>
          <Text style={s.sectionLabel}>Prepared for</Text>
          <Text style={s.bold}>{doc.customer.name}</Text>
          {doc.customer.company ? <Text>{doc.customer.company}</Text> : null}
          {doc.customer.addressLines.map((line, i) => (
            <Text key={i} style={s.muted}>{line}</Text>
          ))}
          {doc.customer.email ? <Text style={s.muted}>{doc.customer.email}</Text> : null}
        </View>

        {doc.quote.title ? <Text style={[s.bold, { fontSize: 11, marginBottom: 10 }]}>{doc.quote.title}</Text> : null}

        <View style={s.tableHead} fixed>
          <Text style={s.cDesc}>Description</Text>
          <Text style={s.cQty}>Qty</Text>
          <Text style={s.cPrice}>Unit price</Text>
          <Text style={s.cTax}>Tax</Text>
          <Text style={s.cTotal}>Amount</Text>
        </View>
        {doc.items.map((item, i) => (
          <View key={i} style={s.row} wrap={false}>
            <View style={s.cDesc}>
              <Text>{item.description}</Text>
              {hasLineDiscount && Number(item.discountPercent) > 0 ? (
                <Text style={s.muted}>Includes {item.discountPercent}% discount</Text>
              ) : null}
            </View>
            <Text style={s.cQty}>{item.quantity}{item.unit ? ` ${item.unit}` : ""}</Text>
            <Text style={s.cPrice}>{money(item.unitPrice)}</Text>
            <Text style={s.cTax}>{item.taxRate}%</Text>
            <Text style={s.cTotal}>{money(item.lineTotal)}</Text>
          </View>
        ))}

        <View style={s.totals} wrap={false}>
          <View style={s.totalRow}><Text style={s.muted}>Subtotal</Text><Text>{money(doc.quote.subtotal)}</Text></View>
          {doc.quote.discountLabel ? (
            <View style={s.totalRow}><Text style={s.muted}>{doc.quote.discountLabel}</Text><Text>-{money(doc.quote.discountTotal)}</Text></View>
          ) : null}
          <View style={s.totalRow}><Text style={s.muted}>Tax</Text><Text>{money(doc.quote.taxTotal)}</Text></View>
          <View style={s.grandRow}><Text>Total</Text><Text>{money(doc.quote.total)}</Text></View>
        </View>

        {doc.quote.notes ? (
          <View style={s.block} wrap={false}>
            <Text style={s.sectionLabel}>Notes</Text>
            <Text>{doc.quote.notes}</Text>
          </View>
        ) : null}
        {doc.quote.terms ? (
          <View style={s.block}>
            <Text style={s.sectionLabel}>Terms</Text>
            <Text>{doc.quote.terms}</Text>
          </View>
        ) : null}

        {doc.quote.status === "accepted" || doc.quote.status === "rejected" ? (
          <View style={s.respond} wrap={false}>
            <Text style={s.bold}>
              {QUOTE_STATUS_LABELS[doc.quote.status]}
              {doc.quote.responseName ? ` by ${doc.quote.responseName}` : ""}
              {doc.quote.respondedAt ? ` on ${formatDate(doc.quote.respondedAt, locale)}` : ""}
            </Text>
          </View>
        ) : publicUrl && open ? (
          <View style={s.respond} wrap={false}>
            <Text style={s.bold}>How to accept this quote</Text>
            <Text>
              Review and accept or decline online{doc.quote.expiryDate ? ` by ${formatDate(doc.quote.expiryDate, locale)}` : ""}:
            </Text>
            <Text style={s.link}>{publicUrl}</Text>
          </View>
        ) : open ? (
          <View style={s.respond} wrap={false}>
            <Text style={s.bold}>How to accept this quote</Text>
            <Text>
              To accept, reply to {doc.organization.email || doc.organization.name}
              {doc.organization.phone ? ` or call ${doc.organization.phone}` : ""}
              {doc.quote.expiryDate ? ` by ${formatDate(doc.quote.expiryDate, locale)}` : ""}.
            </Text>
          </View>
        ) : null}

        <View style={s.footer} fixed>
          <Text>{doc.organization.name} · Quote {doc.quote.number}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export function renderQuotePdf(doc: QuoteDocument, publicUrl?: string | null): Promise<Buffer> {
  return renderToBuffer(<QuotePdf doc={doc} publicUrl={publicUrl} />);
}

export function quotePdfFilename(doc: QuoteDocument): string {
  const safe = doc.quote.number.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "quote";
  return `Quote-${safe}.pdf`;
}
