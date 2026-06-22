/**
 * Root ESLint configuration.
 * Each workspace (apps/api, apps/web) extends this via their own overrides.
 * Run: npx eslint apps/api/src --ext .ts
 *       npx eslint apps/web/src --ext .ts,.tsx
 */

/** @type {import('eslint').Linter.Config} */
module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'prettier', // disables rules that conflict with Prettier
  ],
  rules: {
    // Allow `_` prefix on intentionally unused parameters
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    // No implicit any
    '@typescript-eslint/no-explicit-any': 'warn',
  },
  env: {
    node: true,
    es2022: true,
  },
  ignorePatterns: ['dist/', 'node_modules/'],
};
