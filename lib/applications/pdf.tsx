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

Font.registerHyphenationCallback((word) => [word])

const creator = "Provenfit, after Jake's Resume by Jake Gutierrez (CC BY 4.0)"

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

function Heading({ text }: { text: string }) {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean)
  return (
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

function Role({ entry, education }: { entry: DocumentEntry; education: boolean }) {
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

function Header({ contact }: { contact: Contact }) {
  const links = (contact.links ?? []).filter((link) => link.onResume).map((link) => link.url)
  const details: { text: string; href?: string }[] = [
    ...(contact.phone ? [{ text: contact.phone }] : []),
    ...(contact.email ? [{ text: contact.email, href: `mailto:${contact.email}` }] : []),
    ...(contact.address ? [{ text: contact.address }] : []),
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
