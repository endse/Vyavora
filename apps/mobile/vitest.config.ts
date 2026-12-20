import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['__tests__/**/*.spec.ts', '__tests__/**/*.spec.tsx'],
    exclude: ['__tests__/**/*.e2e.spec.ts', '__tests__/**/*.e2e.spec.tsx', 'node_modules/**'],
    globals: false,
  },
});
