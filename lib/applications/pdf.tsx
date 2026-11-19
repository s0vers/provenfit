// The layout follows Jake's Resume by Jake Gutierrez (https://github.com/jakegut/resume), itself after
// sb2nov/resume, used under CC BY 4.0. It is drawn here from scratch; the PDF's creator field credits it.

import {
  Document,
  Font,
  Link,
  Page,
  renderToBuffer,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer"

import type { Contact } from "@/lib/settings"
import { shownLink } from "@/lib/settings/links"

import {
  datesOf,
  type DocumentEntry,
  type DocumentKind,
  type Section,
  type WrittenDocument,
} from "./document"

// A document breaks lines between words; hyphenating "back-end" or "owner-ship" reads as a typo.
Font.registerHyphenationCallback((word) => [word])

const creator = "Provenfit, after Jake's Resume by Jake Gutierrez (CC BY 4.0)"

// Times is built into every PDF reader, so nothing is shipped and an applicant tracking system reads the text
// as written. Each style sets its own line height, so a large line never overlaps the one under it.
const styles = StyleSheet.create({
  page: {
    paddingVertical: 34,
    paddingHorizontal: 38,
    fontFamily: "Times-Roman",
    fontSize: 10.5,
    lineHeight: 1.2,
    color: "#000000",
  },
  name: { fontFamily: "Times-Bold", fontSize: 24, lineHeight: 1.15, textAlign: "center" },
  title: { fontFamily: "Times-Italic", fontSize: 11, lineHeight: 1.3, textAlign: "center" },
  contact: { fontSize: 10, lineHeight: 1.3, textAlign: "center", marginTop: 2 },
  link: { color: "#000000", textDecoration: "none" },
  heading: {
    marginTop: 9,
    marginBottom: 3,
    paddingBottom: 1,
    borderBottomWidth: 0.6,
    borderBottomColor: "#000000",
    lineHeight: 1.15,
  },
  capital: { fontSize: 13 },
  rest: { fontSize: 10 },
  entry: { marginBottom: 3 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  bold: { fontFamily: "Times-Bold" },
  italic: { fontFamily: "Times-Italic", fontSize: 10 },
  right: { textAlign: "right", flexShrink: 0, paddingLeft: 8 },
  rightItalic: { fontFamily: "Times-Italic", fontSize: 10, textAlign: "right", flexShrink: 0 },
  bullet: { flexDirection: "row", fontSize: 10, paddingLeft: 10, marginTop: 1 },
  mark: { width: 9 },
  bulletText: { flex: 1 },
  skill: { fontSize: 10, marginBottom: 1 },
  paragraph: { marginTop: 10 },
})

/**
 * A heading in small capitals, drawn as LaTeX's \scshape draws them: each word's first letter large and the
 * rest small, all in capitals, so its text reads back as "EXPERIENCE".
 */
function Heading({ text }: { text: string }) {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean)
  return (
    // A heading is never left at the foot of a page without what it heads.
    <Text style={styles.heading} minPresenceAhead={36}>
      {words.map((word, index) => (
        <Text key={index}>
          <Text style={styles.capital}>{word[0]}</Text>
          <Text style={styles.rest}>{word.slice(1)}</Text>
          {index < words.length - 1 ? " " : ""}
        </Text>
      ))}
    </Text>
  )
}

function Bullets({ lines }: { lines: { text: string }[] }) {
  return lines.map((one, index) => (
    <View key={index} style={styles.bullet}>
      <Text style={styles.mark}>•</Text>
      <Text style={styles.bulletText}>{one.text}</Text>
    </View>
  ))
}

/** A role or a qualification: title and dates, then the organisation and place in italics, then its lines. */
function Role({ entry, education }: { entry: DocumentEntry; education: boolean }) {
  // A qualification gives its place on the first row and its dates under it, as a resume does.
  const [first, second] = education ? [entry.place, datesOf(entry)] : [datesOf(entry), entry.place]
  return (
    <View style={styles.entry} wrap={false}>
      <View style={styles.row}>
        <Text style={styles.bold}>{entry.title}</Text>
        <Text style={styles.right}>{first}</Text>
      </View>
      {(entry.organisation || second) && (
        <View style={styles.row}>
          <Text style={styles.italic}>{entry.organisation}</Text>
          <Text style={styles.rightItalic}>{second}</Text>
        </View>
      )}
      <Bullets lines={entry.lines} />
    </View>
  )
}

/** A project: its name and what it is built with, or its address written out, with its dates on the right. */
function Project({ entry }: { entry: DocumentEntry }) {
  const beside = entry.organisation || (entry.link && shownLink(entry.link))
  return (
    <View style={styles.entry} wrap={false}>
      <View style={styles.row}>
        <Text>
          <Text style={styles.bold}>{entry.title}</Text>
          {beside ? <Text style={styles.italic}> | {beside}</Text> : null}
        </Text>
        <Text style={styles.right}>{datesOf(entry)}</Text>
      </View>
      <Bullets lines={entry.lines} />
    </View>
  )
}

function Body({ section }: { section: Section }) {
  switch (section.kind) {
    case "summary":
      return <Text>{section.lines.map((one) => one.text).join(" ")}</Text>
    case "skills":
      return section.lines.map((one, index) => {
        const at = one.text.indexOf(": ")
        return (
          <Text key={index} style={styles.skill}>
            {at > 0 && <Text style={styles.bold}>{one.text.slice(0, at)}: </Text>}
            {at > 0 ? one.text.slice(at + 2) : one.text}
          </Text>
        )
      })
    case "roles":
    case "education":
      return section.entries.map((entry, index) => (
        <Role key={index} entry={entry} education={section.kind === "education"} />
      ))
    case "projects":
      return section.entries.map((entry, index) => <Project key={index} entry={entry} />)
    case "plain":
      return <Bullets lines={section.lines} />
  }
}

/** The header: the name, the title the user gives themselves, then phone, email, place and links on one line. */
function Header({ contact }: { contact: Contact }) {
  const links = (contact.links ?? []).filter((link) => link.onResume).map((link) => link.url)
  const details: { text: string; href?: string }[] = [
    ...(contact.phone ? [{ text: contact.phone }] : []),
    ...(contact.email ? [{ text: contact.email, href: `mailto:${contact.email}` }] : []),
    ...(contact.address ? [{ text: contact.address }] : []),
    // An applicant tracking system reads text, not where a word links to, so each address is written out.
    ...links.map((url) => ({ text: shownLink(url), href: url })),
  ]
  return (
    <View>
      {contact.name && <Text style={styles.name}>{contact.name}</Text>}
      {contact.title && <Text style={styles.title}>{contact.title}</Text>}
      {details.length > 0 && (
        <Text style={styles.contact}>
          {details.map((detail, index) => (
            <Text key={index}>
              {index > 0 ? " | " : ""}
              {detail.href ? (
                <Link src={detail.href} style={styles.link}>
                  {detail.text}
                </Link>
              ) : (
                detail.text
              )}
            </Text>
          ))}
        </Text>
      )}
    </View>
  )
}

/**
 * Renders a written document as a PDF. This is the one place the user's contact details join the text: the
 * model that wrote it never saw them. `counted` is told how many pages it runs to, as it is laid out.
 */
export function renderPdf(
  kind: DocumentKind,
  document: WrittenDocument,
  contact: Contact,
  counted?: (pages: number) => void,
) {
  const letter = kind === "cover_letter"
  return renderToBuffer(
    <Document
      title={contact.name ? `${contact.name}, ${kind.replace("_", " ")}` : undefined}
      creator={creator}
      producer={creator}
    >
      <Page size="LETTER" style={styles.page}>
        {counted && (
          // Drawn on every page and empty, so the page count is known without reading the PDF back.
          <Text
            fixed
            render={({ totalPages }) => {
              counted(totalPages)
              return ""
            }}
          />
        )}
        <Header contact={contact} />
        {document.sections.map((section, index) =>
          letter ? (
            // A letter's sentences run on as one paragraph; its sections have no headings.
            <Text key={index} style={styles.paragraph}>
              {section.lines.map((one) => one.text).join(" ")}
            </Text>
          ) : (
            <View key={index}>
              {section.heading !== "" && <Heading text={section.heading} />}
              <Body section={section} />
            </View>
          ),
        )}
      </Page>
    </Document>,
  )
}
