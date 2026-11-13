import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The Docker image copies the traced server from .next/standalone, not node_modules.
  output: "standalone",
  // site/ holds its own lockfile, which would otherwise make Next guess the wrong root.
  outputFileTracingRoot: import.meta.dirname,
  // The embedding model runs on native bindings, which must load from node_modules, not from a bundle. The
  // browser driver loads parts of itself by path, which a bundle breaks.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "puppeteer-core"],
  // An uploaded resume is often over the 1 MB default. lib/knowledge/document.ts refuses anything over 10 MB.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  // A job's page was once addressed by a search and the job. A job needs no search now, so an old link, such as
  // one in a chat or a bookmark, goes to the job's own page.
  redirects: async () => [
    { source: "/jobs/:search/:jobId([0-9a-f-]{36})", destination: "/jobs/:jobId", permanent: true },
  ],
}

export default nextConfig
