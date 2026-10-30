import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The repository root holds the app's own lockfile. Pin the root here so this site never resolves from it.
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  images: { formats: ["image/avif", "image/webp"] },
}

export default nextConfig
