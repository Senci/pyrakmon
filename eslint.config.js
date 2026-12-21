import js from "@eslint/js";
import globals from "globals";
import svelte from "eslint-plugin-svelte";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["build/**", "node_modules/**"],
  },
  js.configs.recommended,
  {
    files: ["tests/svelte-*.mjs"],
    languageOptions: { globals: { Bun: "readonly" } },
  },
  ...tseslint.configs.recommended,
  ...svelte.configs["flat/recommended"],
  {
    files: [
      "src/**/*.{js,ts,svelte}",
      "tests/svelte-*.{mjs,ts,svelte}",
      "spikes/svelte-host/**/*.{js,mjs,svelte}",
    ],
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["src/**/*.js", "spikes/**/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["**/*.mjs", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ["**/*.svelte"],
    languageOptions: {
      globals: {
        ...globals.browser,
        DOMMatrix: "readonly",
        DOMPoint: "readonly",
        PointerEvent: "readonly",
        SVGCircleElement: "readonly",
        SVGElement: "readonly",
        SVGSVGElement: "readonly",
      },
      parserOptions: { parser: tseslint.parser },
    },
  },
);
