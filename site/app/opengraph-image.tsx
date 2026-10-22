import { ImageResponse } from "next/og"

export const alt =
  "Provenfit. A job search that shows its work. Open source and self-hosted."
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const paper = "#f8f5ef"
const ink = "#2a2520"
const muted = "#6b635b"
const accent = "#357426"
const rule = "rgba(42, 37, 32, 0.35)"

// The homepage motif: the margin rule runs down and turns into the long arm of the mark.
const mark = 72
const tip = { x: (20.64 / 24) * mark, y: (6.12 / 24) * mark }

// Satori needs a TTF, which next/font does not expose. Subsetting to the drawn text keeps the download small.
async function newsreader(text: string) {
  const css = await fetch(
    `https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@72,500&text=${encodeURIComponent(text)}`
  ).then((r) => r.text())
  const url = css.match(/src: url\((.+?)\) format\('truetype'\)/)?.[1]
  if (!url) throw new Error("Google Fonts returned no TTF for Newsreader")
  return fetch(url).then((r) => r.arrayBuffer())
}

const headline = "A job search that shows its work."
const subline =
  "Every requirement it marks as met cites the fact that meets it."
const footer = "Open source · Self-hosted · github.com/s0vers/provenfit"

export default async function Image() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        background: paper,
        color: ink,
        padding: "72px 88px",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: mark,
          marginRight: 48,
        }}
      >
        <div
          style={{
            width: 2,
            flexGrow: 1,
            marginLeft: tip.x - 1,
            background: rule,
          }}
        />
        <svg
          width={mark}
          height={mark}
          viewBox="0 0 24 24"
          style={{ marginTop: -tip.y }}
        >
          <path
            d="M4.94 8.07 10.01 13.14 8.97 14.18 10.59 15.8 9.74 16.65 8.12 15.04 7.07 16.08 2 11.01Z"
            fill={accent}
          />
          <path
            d="M19.28 4.76 22 7.48 10.24 19.24 7.51 16.52 8.12 15.92 9.74 17.54 11.47 15.8 9.85 14.18Z"
            fill={ink}
          />
        </svg>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          flexGrow: 1,
        }}
      >
        <div style={{ fontSize: 44 }}>Provenfit</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              fontSize: 96,
              lineHeight: 1.02,
              letterSpacing: -2,
              maxWidth: 860,
            }}
          >
            {headline}
          </div>
          <div style={{ fontSize: 30, color: muted, marginTop: 32 }}>
            {subline}
          </div>
        </div>
        <div style={{ fontSize: 26, color: muted }}>{footer}</div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        {
          name: "Newsreader",
          data: await newsreader(`Provenfit${headline}${subline}${footer}`),
          weight: 500,
          style: "normal",
        },
      ],
    }
  )
}
