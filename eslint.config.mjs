import { defineConfig } from "eslint/config";
import next from "eslint-config-next";
import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

const firebaseRulesConfig = firebaseRulesPlugin.configs["flat/recommended"];

export default defineConfig([
  {
    ignores: [
      "dist/**/*",
      ".next/**/*",
      "node_modules/**/*",
      ".aistudio/**/*",
      "coverage/**/*",
      "docs/**/*",
      "public/**/*",
      "scripts/**/*",
      "supabase/**/*",
    ],
  },
  {
    extends: [...next],
  },
  {
    ...firebaseRulesConfig,
    languageOptions: {
      ...firebaseRulesConfig.languageOptions,
      parser: {
        meta: {
          name: "@firebase/eslint-plugin-security-rules/parser",
          version: "0.0.2",
        },
        parseForESLint: firebaseRulesConfig.languageOptions.parser.parseForESLint,
      },
    },
  },
]);

