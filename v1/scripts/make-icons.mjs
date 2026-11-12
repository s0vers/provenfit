// Writes every icon file from the one mark below: both favicons as SVG, favicon.ico, the Apple touch icon,
// and the notifier icon. Run with `node scripts/make-icons.mjs` after changing the mark or its colors.
import { writeFileSync } from "node:fs"
import sharp from "sharp"

// A check built from two pieces: the short arm ends in a tenon that seats in a mortise cut into the long arm.
// Drawn in a 24-unit box, the same paths components/brand.tsx and the homepage use.
const short =
  "M4.94 8.07L10.01 13.14L8.97 14.18L10.59 15.8L9.74 16.65L8.12 15.04L7.07 16.08L2 11.01Z"
const long =
  "M19.28 4.76L22 7.48L10.24 19.24L7.51 16.52L8.12 15.92L9.74 17.54L11.47 15.8L9.85 14.18Z"

// Hex values of the app's tokens in app/globals.css.
const color = {
  ink: "#13161c", // --foreground, light
  inkGreen: "#307c1b", // --signal-ink, light
  paper: "#e6e8ec", // --foreground, dark
  lime: "#a6e146", // --signal-ink, dark
  signal: "#c6fb50", // --signal, light
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 22 22">
<style>.l{fill:${color.ink}}.s{fill:${color.inkGreen}}@media (prefers-color-scheme:dark){.l{fill:${color.paper}}.s{fill:${color.lime}}}</style>
<path class="s" d="${short}"/><path class="l" d="${long}"/>
</svg>
`

// The rasters land on backgrounds we do not control (iOS home screens, light and dark Windows toasts),
// so they carry their own dark tile.
function tile(size, { radius }) {
  const scale = 1.2
  const offset = (32 - 24 * scale) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
<rect width="32" height="32" rx="${radius}" fill="${color.ink}"/>
<g transform="translate(${offset} ${offset}) scale(${scale})"><path d="${short}" fill="${color.signal}"/><path d="${long}" fill="#ffffff"/></g>
</svg>`
}

const png = (svg) => sharp(Buffer.from(svg)).png().toBuffer()

// ICO may hold PNG data directly: a 6-byte header, a 16-byte entry per image, then the images.
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i
    header.writeUInt8(size % 256, at)
    header.writeUInt8(size % 256, at + 1)
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(data.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...images.map((image) => image.data)])
}

const root = new URL("..", import.meta.url)
const out = (path) => new URL(path, root)

writeFileSync(out("app/icon.svg"), favicon)
writeFileSync(out("site/app/icon.svg"), favicon)
writeFileSync(
  out("app/favicon.ico"),
  ico(
    await Promise.all(
      [16, 32, 48].map(async (size) => ({
        size,
        data: await png(tile(size, { radius: 7 })),
      }))
    )
  )
)
// iOS rounds the corners itself and fills transparency with black, so this one is square and opaque.
writeFileSync(out("app/apple-icon.png"), await png(tile(180, { radius: 0 })))
writeFileSync(out("public/icon.png"), await png(tile(256, { radius: 7 })))
console.log(
  "Wrote app/icon.svg, site/app/icon.svg, app/favicon.ico, app/apple-icon.png, public/icon.png"
)
