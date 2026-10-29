import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Destructuring a field away to drop it, as in const { vector, ...rest } = chunk, is the point, not a mistake.
    rules: { "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }] },
  },
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/][arguments.length=0]",
          message: "Locale-dependent formatting differs between server and browser and breaks hydration. Use formatDate from @/lib/format.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The public homepage is its own Next.js project with its own lint setup.
    "site/**",
    // Local-only and gitignored: personal data, old data, notes and audit runs.
    "userInfo/**",
    "data-json-legacy/**",
    "teach/**",
    ".audit/**",
  ]),
]);

export default eslintConfig;
