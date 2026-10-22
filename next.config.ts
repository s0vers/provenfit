import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The local embedding model runs on native ONNX bindings, which must load from node_modules, not a bundle.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node"],
  // Another site must not frame Provenfit and trick a click on its buttons. The app frames its own resume PDF,
  // so framing by the same origin stays allowed. X-Frame-Options covers browsers that predate frame-ancestors.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ],
    },
  ],
}

export default nextConfig
