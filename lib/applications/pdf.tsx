import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer"

import type { Contact } from "@/lib/settings"
import { shownLink } from "@/lib/settings/links"

import type { DocumentKind, WrittenDocument } from "./document"

// A document breaks lines between words; hyphenating "back-end" or "owner-ship" reads as a typo.
Font.registerHyphenationCallback((word) => [word])

const ink = "#18181b"
const muted = "#52525b"
const rule = "#d4d4d8"

// One column of plain text in a built-in font, which is what applicant tracking systems read most reliably.
const styles = StyleSheet.create({
  page: {
    paddingVertical: 40,
    paddingHorizontal: 52,
    fontFamily: "Helvetica",
    fontSize: 10,
    lineHeight: 1.45,
    color: ink,
  },
  name: { fontFamily: "Helvetica-Bold", fontSize: 18, lineHeight: 1.2 },
  contact: { color: muted, marginTop: 3 },
  heading: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10.5,
    marginTop: 14,
    marginBottom: 4,
    paddingBottom: 3,
    borderBottomWidth: 0.75,
    borderBottomColor: rule,
  },
  line: { marginBottom: 2.5 },
  paragraph: { marginTop: 10 },
})

/**
 * Renders a written document as a PDF. This is the one place the user's contact details join the text: the
 * model that wrote it never saw them.
 */
export function renderPdf(kind: DocumentKind, document: WrittenDocument, contact: Contact) {
  const links = (contact.links ?? []).filter((link) => link.onResume).map((link) => link.url)
  const details = [contact.email, contact.phone, contact.address, ...links.map(shownLink)].filter(
    Boolean,
  )
  const letter = kind === "cover_letter"
  return renderToBuffer(
    <Document title={contact.name ? `${contact.name}, ${kind.replace("_", " ")}` : undefined}>
      <Page size="A4" style={styles.page}>
        {contact.name && <Text style={styles.name}>{contact.name}</Text>}
        {details.length > 0 && <Text style={styles.contact}>{details.join("  ·  ")}</Text>}
        {document.sections.map((section, index) => (
          <View key={index} style={letter ? styles.paragraph : undefined}>
            {section.heading !== "" && <Text style={styles.heading}>{section.heading}</Text>}
            {letter ? (
              // A letter's sentences run on as one paragraph; a resume's lines each stand alone.
              <Text>{section.lines.map((one) => one.text).join(" ")}</Text>
            ) : (
              section.lines.map((one, position) => (
                <Text key={position} style={styles.line}>
                  {one.text}
                </Text>
              ))
            )}
          </View>
        ))}
      </Page>
    </Document>,
  )
}
