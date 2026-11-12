import { ImageResponse } from "next/og"

export const alt =
  "Provenfit: jobs you actually fit, with the proof. A free, self-hosted job search."
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

// The app's light tokens. A social card is always shown on someone else's background, so it has no dark version.
const canvas = "#f1f0ec"
const pane = "#ffffff"
const ink = "#14211d"
const muted = "#5f6b66"
const proof = "#0f4a3c"
const open = "#f0b84a"

// Satori needs a TTF, which next/font does not expose. Subsetting to the drawn text keeps the download small.
async function googleFont(family: string, weight: number, text: string) {
  const css = await fetch(
    `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:wght@${weight}&text=${encodeURIComponent(text)}`
  ).then((r) => r.text())
  const url = css.match(/src: url\((.+?)\) format\('truetype'\)/)?.[1]
  if (!url) throw new Error(`Google Fonts returned no TTF for ${family}`)
  return fetch(url).then((r) => r.arrayBuffer())
}

const headline = ["Jobs you actually fit,", "with the proof."]
const subline =
  "A free job search assistant that runs on your computer and shows the proof behind every match."
const footer = "github.com/s0vers/provenfit"

export default async function Image() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        background: canvas,
        padding: 28,
        fontFamily: "Instrument Sans",
      }}
    >
      {/* One floating pane on the canvas, as every surface in the app is. */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: pane,
          color: ink,
          borderRadius: 44,
          padding: "56px 64px",
          boxShadow: "0 0 0 2px rgba(20, 33, 29, 0.05), 0 16px 32px -12px rgba(20, 33, 29, 0.14)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 40, fontWeight: 600 }}
          >
            <svg width={60} height={60} viewBox="0 0 24 24">
              <rect width="24" height="24" rx="7" fill={proof} />
              <path
                d="M6.5 12.5l3.7 3.7L17.5 8.5"
                fill="none"
                stroke="#fff"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Provenfit
          </div>
          {/* The proof strip: four requirements proven and one open. */}
          <div style={{ display: "flex", gap: 6 }}>
            {[proof, proof, proof, proof, open].map((color, index) => (
              <div
                key={index}
                style={{ width: 64, height: 16, borderRadius: 8, background: color }}
              />
            ))}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontWeight: 600,
              fontSize: 92,
              lineHeight: 1.03,
              letterSpacing: -3,
            }}
          >
            {headline.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </div>
          <div style={{ fontSize: 30, color: muted, marginTop: 30, maxWidth: 900 }}>{subline}</div>
        </div>
        <div style={{ fontSize: 24, color: muted }}>{footer}</div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        {
          name: "Instrument Sans",
          data: await googleFont("Instrument Sans", 600, `${headline.join("")}Provenfit`),
          weight: 600,
          style: "normal",
        },
        {
          name: "Instrument Sans",
          data: await googleFont("Instrument Sans", 400, `${subline}${footer}`),
          weight: 400,
          style: "normal",
        },
      ],
    }
  )
}
