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
      'next/link': path.resolve(srcRoot, 'lib/next-link-shim.tsx'),
      'next/navigation': path.resolve(srcRoot, 'lib/next-navigation-shim.tsx'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/e2e/**/*.e2e.spec.ts', 'src/e2e/**/*.e2e.spec.tsx'],
    exclude: ['node_modules/**'],
    globals: false,
  },
});
