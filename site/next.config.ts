import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The repository root holds the app's own lockfile. Pin the root here so this site never resolves from it.
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  images: {
    formats: ["image/avif", "image/webp"],
    // Only the widths the screenshots are shown at, at 1x to 3x, so each srcset stays short.
    deviceSizes: [640, 750, 1080, 1280, 1920, 2560],
    imageSizes: [384],
    qualities: [60, 75],
  },
}

export default nextConfig
