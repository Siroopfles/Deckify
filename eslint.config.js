import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import deckifyPlugin from "./scripts/eslint-plugin-deckify.mjs";

export default tseslint.config(
  {
    ignores: ["dist/", "node_modules/", "**/*.js"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
      deckify: deckifyPlugin,
    },
    rules: {
      // Relax recommended rules for existing code
      "no-empty": "warn",

      // React Hooks
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",

      // Complexity
      complexity: ["warn", 15],
      "max-depth": ["warn", 4],
      "max-lines-per-function": [
        "warn",
        { max: 80, skipBlankLines: true, skipComments: true },
      ],
      "max-params": ["warn", 4],

      // TypeScript tweaks
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",

      // Custom Deckify AST rules (D-06)
      "deckify/valid-i18n-key": "error",
      "deckify/no-flow-children-row": "error",
      "deckify/no-raw-img": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      // Controller focus guard: prefer DeckifyPillButton or explicit onGamepadFocus when styling DialogButton
      "no-restricted-syntax": [
        "warn",
        {
          selector:
            "JSXOpeningElement[name.name='DialogButton']:has(JSXAttribute[name.name='style']):not(:has(JSXAttribute[name.name='onGamepadFocus']))",
          message:
            "Styled <DialogButton> without onGamepadFocus can hide SteamOS controller focus highlights. Use DeckifyPillButton or add onGamepadFocus/onGamepadBlur.",
        },
      ],
    },
  },
  {
    files: ["src/features/**/*.{ts,tsx}"],
    rules: {
      // Import layering (D-07): app -> features -> core/contracts/shared/i18n
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../app", "../app/**", "../../app", "../../app/**", "../../../app", "../../../app/**", "@/app/**"],
              message: "Layering violation: features must not import from app.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/core/**/*.{ts,tsx}", "src/contracts/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "../features",
                "../features/**",
                "../../features",
                "../../features/**",
                "../../../features",
                "../../../features/**",
                "@/features/**",
                "../app",
                "../app/**",
                "../../app",
                "../../app/**",
                "../../../app",
                "../../../app/**",
                "@/app/**",
              ],
              message: "Layering violation: core/contracts must not import from features or app.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}", "src/i18n/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "../features",
                "../features/**",
                "../../features",
                "../../features/**",
                "../../../features",
                "../../../features/**",
                "@/features/**",
                "../app",
                "../app/**",
                "../../app",
                "../../app/**",
                "../../../app",
                "../../../app/**",
                "@/app/**",
              ],
              message: "Layering violation: shared/i18n must not import from features or app.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "max-lines-per-function": "off",
    },
  },
);
