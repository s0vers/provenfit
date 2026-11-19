import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: import.meta.dirname,
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "puppeteer-core"],
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  redirects: async () => [
    { source: "/jobs/:search/:jobId([0-9a-f-]{36})", destination: "/jobs/:jobId", permanent: true },
  ],
}

export default nextConfig
