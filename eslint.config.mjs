import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "next-env.d.ts",
      "public/sw*.js",
      "public/swe-worker*.js",
      "src/components/ui/**", // vendored shadcn/ui primitives
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,mjs}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      "@next/next": nextPlugin,
      "react-hooks": reactHooks,
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      ...reactHooks.configs.recommended.rules,

      // Unused code is the single most common source of drift in this repo.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // `any` is used in ~40 places today; warn so it does not grow, rather
      // than failing the build on day one.
      "@typescript-eslint/no-explicit-any": "warn",
      "no-console": ["warn", { allow: ["warn", "error"] }],
      "@typescript-eslint/no-empty-object-type": "off",

      /*
       * A warning, not an error, and deliberately so.
       *
       * This rule ships with the React Compiler lint preset and targets React
       * 19 patterns. This app is on React 18 and every one of the ~12 hits is
       * the same shape: a provider reading `localStorage` in a mount effect and
       * setting state, because that value is not available during SSR. The
       * refactor to `useSyncExternalStore` is worth doing, but it changes
       * hydration and theme-flash behaviour across every context provider, so
       * it should be its own reviewed change rather than a condition of the
       * build going green. Keeping it visible as a warning means new instances
       * are still surfaced.
       */
      "react-hooks/set-state-in-effect": "warn",
    },
  }
);
