import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", ".wrangler", "coverage", "scans", "worker/worker-configuration.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["src/**/*.{ts,tsx}", "test/ui/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-refresh": reactRefresh },
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.strict],
    rules: {
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      // Scrollable regions must be keyboard-focusable (WCAG 2.1.1); allow tabIndex on role="region".
      "jsx-a11y/no-noninteractive-tabindex": ["error", { tags: [], roles: ["tabpanel", "region"] }],
    },
  },
  {
    // Test helpers mix components and functions; fast refresh doesn't apply.
    files: ["test/ui/**/*.{ts,tsx}"],
    rules: { "react-refresh/only-export-components": "off" },
  },
  {
    // shadcn-generated primitives export variants next to components.
    files: ["src/components/ui/**/*.tsx"],
    rules: { "react-refresh/only-export-components": "off" },
  },
  {
    files: ["worker/**/*.ts", "test/worker/**/*.ts"],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ["*.config.{js,ts}", "public/**/*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
