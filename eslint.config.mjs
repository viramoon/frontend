import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import { moduleBoundaries } from './scripts/module-boundaries.mjs';

const generated = 'src/api/generated/**';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**'] },
  { ...js.configs.recommended, ignores: [generated] },
  ...tseslint.configs.recommended.map((config) =>
    config.rules ? { ...config, ignores: [generated] } : config,
  ),
  {
    files: [generated],
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  },
  {
    files: ['**/*.mjs', 'vite.config.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
    languageOptions: { globals: globals.browser },
    plugins: {
      architecture: { rules: { 'module-boundaries': moduleBoundaries } },
    },
    rules: { 'architecture/module-boundaries': 'error' },
  },
);
