import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "next-env.d.ts",
    // v1 is reference only and site is its own project; each has its own lint setup.
    "v1/**",
    "site/**",
    // assistant-ui's components, kept as they ship so they can be updated from its registry.
    "components/assistant-ui/**",
    // Local-only and gitignored.
    "userInfo/**",
    "teach/**",
  ]),
])
