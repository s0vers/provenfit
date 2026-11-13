import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "next-env.d.ts",
    // site is its own project, with its own lint setup.
    "site/**",
    // assistant-ui's components, kept as they ship so they can be updated from its registry.
    "components/assistant-ui/**",
    // Local-only and gitignored.
    "userInfo/**",
    "teach/**",
  ]),
])
