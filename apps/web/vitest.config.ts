import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, 'src');

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': srcRoot,
      // Its built files are CommonJS, which the browser build cannot take apart.
      '@vyavora/contracts': path.resolve(__dirname, '../../packages/contracts/src/index.ts'),
      'next/link': path.resolve(srcRoot, 'lib/next-link-shim.tsx'),
      'next/navigation': path.resolve(srcRoot, 'lib/next-navigation-shim.tsx'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.ts', 'src/**/*.spec.tsx'],
    exclude: ['src/e2e/**', 'node_modules/**'],
    globals: false,
  },
});
