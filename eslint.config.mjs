// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', 'docs/**', 'promo-videos/**', 'test-results/**', 'playwright-report/**', '.claude/**', '.data/**', '.github/modernize/**', 'apps/mobile/{ios,android,.expo}/**', '**/*.d.ts', 'neon.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Async correctness: an unawaited promise in a request handler or transaction is a real bug.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false, arguments: false } }],
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'prefer-const': 'error',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'apps/mobile/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // Metro resolves images through require(); Jest's config is CommonJS.
    files: ['apps/mobile/**/*.{ts,tsx,js}'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // The React Compiler reads `x!.id` while rendering, even inside a callback, so a null `x` crashes the screen.
    files: ['apps/mobile/src/**/*.{ts,tsx}'],
    ignores: ['apps/mobile/src/api/client.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'error' },
  },
  {
    // Scripts and tests talk to the console and to raw drivers on purpose.
    files: ['scripts/**', '**/scripts/**', '**/test/**', 'tests/**', '**/*.config.*', 'eslint.config.mjs'],
    rules: { 'no-console': 'off' },
  },
  {
    // Outside every tsconfig: linted without type information.
    files: ['**/*.{js,mjs,cjs}', '**/*.config.ts', 'tests/e2e/**', 'packages/shared/test/**', 'scripts/**/*.ts'],
    ...tseslint.configs.disableTypeChecked,
  },
);
