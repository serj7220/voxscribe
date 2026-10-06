/** @type {import('lint-staged').Configuration} */
export default {
  // ESLint first (may auto-fix import order), then Prettier formats the result.
  '*.{ts,tsx,js,mjs,cjs}': ['eslint --fix --no-warn-ignored', 'prettier --write'],
  '*.{json,md,yml,yaml,css,html}': 'prettier --write',
};
