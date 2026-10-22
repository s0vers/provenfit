import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The local embedding model runs on native ONNX bindings, which must load from node_modules, not a bundle.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node"],
}

export default nextConfig
