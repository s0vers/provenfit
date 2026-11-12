import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The Docker image copies the traced server from .next/standalone, not node_modules.
  output: "standalone",
  // v1/ and site/ hold their own lockfiles, which would otherwise make Next guess the wrong root.
  outputFileTracingRoot: import.meta.dirname,
}

export default nextConfig
