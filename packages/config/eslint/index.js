// Shared ESLint flat configs for ShopPulse.
// - base:  TypeScript (type-aware for src/), no `any`, no `@ts-ignore`
// - react: base + react-hooks
// - next:  react + @next/eslint-plugin-next (core-web-vitals)
import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const SRC_TS = ['src/**/*.{ts,tsx,mts,cts}'];

/** Rules shared by every TypeScript file, type-aware or not. */
const strictTsRules = {
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/ban-ts-comment': [
    'error',
    {
      'ts-ignore': true,
      'ts-nocheck': true,
      'ts-expect-error': 'allow-with-description',
      minimumDescriptionLength: 5,
    },
  ],
  '@typescript-eslint/consistent-type-imports': 'error',
  '@typescript-eslint/no-unused-vars': [
    'error',
    { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
  ],
};

export const base = defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/next-env.d.ts',
    ],
  },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  // Every TS file (config files included): syntactic rules only.
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [tseslint.configs.recommended],
    rules: strictTsRules,
  },
  // Source code: full type-aware rules.
  {
    files: SRC_TS,
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true },
    },
    rules: strictTsRules,
  },
);

export const react = defineConfig(
  base,
  {
    files: ['**/*.{jsx,tsx}'],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
  },
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },
);

export const next = defineConfig(react, {
  files: ['**/*.{js,jsx,ts,tsx}'],
  extends: [nextPlugin.configs['core-web-vitals']],
});
