import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 750, 1080, 1280, 1920, 2560],
    imageSizes: [384],
    qualities: [60, 75],
  },
}

export default nextConfig
