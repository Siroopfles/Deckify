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
      "react-hooks/exhaustive-deps": "warn",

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

      // SteamOS/CEF invariants (hard errors)
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='flow-children'][value.value='row']",
          message: "Use flow-children='horizontal' for GamepadUI spatial navigation",
        },
        {
          selector: "JSXOpeningElement[name.name='img']",
          message:
            "Use <DeckifyImage> for Steam CEF CSP Base64 proxying; raw <img> is only allowed inside DeckifyImage.tsx or test stubs with eslint-disable-next-line",
        },
      ],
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
);
