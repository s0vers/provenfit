import { ImageResponse } from "next/og"

export const alt =
  "Provenfit: jobs you actually fit, with receipts. A free, self-hosted job search."
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const paper = "#ffffff"
const ink = "#1c1e24"
const muted = "#646a76"
const signal = "#d4f25a"
const signalInk = "#3f8a2c"

// Satori needs a TTF, which next/font does not expose. Subsetting to the drawn text keeps the download small.
async function googleFont(family: string, weight: number, text: string) {
  const css = await fetch(
    `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:wght@${weight}&text=${encodeURIComponent(text)}`
  ).then((r) => r.text())
  const url = css.match(/src: url\((.+?)\) format\('truetype'\)/)?.[1]
  if (!url) throw new Error(`Google Fonts returned no TTF for ${family}`)
  return fetch(url).then((r) => r.arrayBuffer())
}

const lead = "jobs you actually fit,"
const marked = "with receipts."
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
        flexDirection: "column",
        justifyContent: "space-between",
        background: paper,
        color: ink,
        padding: "72px 88px",
        fontFamily: "Archivo",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          fontSize: 40,
          fontWeight: 600,
        }}
      >
        <svg width={52} height={52} viewBox="0 0 24 24">
          <path
            d="M4.94 8.07 10.01 13.14 8.97 14.18 10.59 15.8 9.74 16.65 8.12 15.04 7.07 16.08 2 11.01Z"
            fill={signalInk}
          />
          <path
            d="M19.28 4.76 22 7.48 10.24 19.24 7.51 16.52 8.12 15.92 9.74 17.54 11.47 15.8 9.85 14.18Z"
            fill={ink}
          />
        </svg>
        Provenfit
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontFamily: "JetBrains Mono",
            fontWeight: 800,
            fontSize: 88,
            lineHeight: 1,
            letterSpacing: -4,
          }}
        >
          <div>{lead}</div>
          <div style={{ display: "flex" }}>
            <div
              style={{
                display: "flex",
                padding: "0 8px",
                backgroundImage: `linear-gradient(transparent 52%, ${signal} 52%, ${signal} 92%, transparent 92%)`,
              }}
            >
              {marked}
            </div>
          </div>
        </div>
        <div
          style={{ fontSize: 30, color: muted, marginTop: 36, maxWidth: 900 }}
        >
          {subline}
        </div>
      </div>
      <div style={{ fontSize: 24, color: muted }}>{footer}</div>
    </div>,
    {
      ...size,
      fonts: [
        {
          name: "JetBrains Mono",
          data: await googleFont("JetBrains Mono", 800, `${lead}${marked}`),
          weight: 800,
          style: "normal",
        },
        {
          name: "Archivo",
          data: await googleFont("Archivo", 400, `${subline}${footer}`),
          weight: 400,
          style: "normal",
        },
        {
          name: "Archivo",
          data: await googleFont("Archivo", 600, "Provenfit"),
          weight: 600,
          style: "normal",
        },
      ],
    }
  )
}
