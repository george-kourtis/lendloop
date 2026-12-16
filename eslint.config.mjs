import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";
import convexPlugin from "@convex-dev/eslint-plugin";

const TS_FILES = ["**/*.ts", "**/*.tsx", "**/*.mts"];

// The plugin Next already registers, so its strict preset can be reused.
const jsxA11y = nextVitals.find((c) => c.plugins?.["jsx-a11y"]).plugins[
  "jsx-a11y"
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  // Strict, type-aware TypeScript rules.
  {
    files: TS_FILES,
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Flags `onClick={() => setOpen(false)}`: normal React, not a bug.
      "@typescript-eslint/no-confusing-void-expression": "off",
      // Numbers in template strings are fine; objects and nullables aren't.
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true },
      ],
      // Props and data shapes are written as `type` across the codebase.
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/consistent-type-imports": "error",
      // A `default:` branch is a deliberate catch-all.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
      // Async event handlers (onClick={async () => …}) are normal in React.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
      // Only numbers are unsafe in `cond && <X />` (0 renders as "0"), so
      // flag number conditions with types instead of banning `&&` in JSX.
      "@typescript-eslint/strict-boolean-expressions": [
        "error",
        {
          allowString: true,
          allowNumber: false,
          allowNullableObject: true,
          allowNullableBoolean: true,
          allowNullableString: true,
          allowNullableNumber: false,
          allowAny: false,
        },
      ],
      // `const { _id, ...rest } = doc` is how fields are dropped.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { ignoreRestSiblings: true },
      ],
    },
  },

  // Plain JS (config, scripts) is not in the TypeScript project: no type-aware
  // rules there.
  {
    files: ["**/*.{js,mjs,cjs}"],
    extends: [tseslint.configs.disableTypeChecked],
  },

  // React and accessibility.
  {
    files: ["**/*.tsx"],
    rules: {
      ...jsxA11y.configs.strict.rules,
      // Escape-to-close on a form or panel is fine without a role; pointer
      // handlers on non-interactive elements are still errors.
      "jsx-a11y/no-noninteractive-element-interactions": [
        "error",
        { handlers: ["onClick", "onMouseDown", "onMouseUp", "onKeyPress"] },
      ],
      "jsx-a11y/no-static-element-interactions": [
        "error",
        { handlers: ["onClick", "onMouseDown", "onMouseUp", "onKeyPress"] },
      ],
      // One component per .tsx file (see AGENTS.md).
      "react/no-multi-comp": "error",
      "react/function-component-definition": [
        "error",
        {
          namedComponents: "function-declaration",
          unnamedComponents: "arrow-function",
        },
      ],
      "react/self-closing-comp": "error",
      "react/jsx-no-useless-fragment": ["error", { allowExpressions: true }],
      "react/no-array-index-key": "error",
      "react/button-has-type": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },

  // General hygiene.
  {
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-console": ["error", { allow: ["warn", "error"] }],
      "import/no-cycle": "error",
      "import/no-duplicates": "error",
    },
  },

  // Convex's own rules for backend code.
  {
    files: ["convex/**/*.ts"],
    plugins: { "@convex-dev": convexPlugin },
    rules: {
      "@convex-dev/no-old-registered-function-syntax": "error",
      "@convex-dev/require-args-validator": "error",
      "@convex-dev/explicit-table-ids": "error",
      "@convex-dev/no-schema-import-cycle": "error",
      "@convex-dev/no-filter-in-query": "error",
      "@convex-dev/no-collect-in-query": "error",
      "@convex-dev/no-top-of-hour-crons": "error",
      "@convex-dev/no-duplicate-indexes": "error",
      "@convex-dev/no-process-env": "error",
      "@convex-dev/no-time-or-random-in-queries": "error",
    },
  },

  // The backend never depends on frontend code.
  {
    files: ["convex/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/app/*",
                "@/components/*",
                "@/contexts/*",
                "@/hooks/*",
                "@/lib/*",
                "@/types/*",
                "**/../app/*",
                "**/../components/*",
                "**/../contexts/*",
                "**/../hooks/*",
                "**/../lib/*",
                "**/../types/*",
              ],
              message:
                "convex/ must not import frontend code; put shared code in convex/lib.",
            },
          ],
        },
      ],
    },
  },

  // Tests read loosely typed results (JSON, mocks); `any` is fine there.
  {
    files: ["tests/**"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      // vi.fn(async () => …) mocks don't need an await.
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-unnecessary-type-parameters": "off",
    },
  },

  // Turn off ESLint rules that conflict with Prettier (Prettier owns formatting).
  prettier,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-e2e/**", // the e2e app server's build folder
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated by Convex.
    "convex/_generated/**",
  ]),
]);

export default eslintConfig;
